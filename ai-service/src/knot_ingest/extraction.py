"""PDF validation and page-aware text extraction (pypdf, BSD licence, pinned).

Pages without a text layer become empty page texts. OCR is optional (knot_ingest.ocr) and only
runs for a document that would otherwise be refused. Never logs document text.
"""

from __future__ import annotations

import io
import logging
import re
from dataclasses import dataclass

import pypdf
from pypdf.errors import FileNotDecryptedError

from knot_ingest.errors import IngestFailure
from knot_ingest.handwriting import pages_to_read
from knot_ingest.normalize import normalize_page_text
from knot_ingest.ocr import OcrOptions
from knot_ingest.pages import DEFAULT as DEFAULT_THRESHOLDS, LAYER, OCR, PageClass, PageDecision, choose, classify_page, vocabulary
from knot_ingest.schemas import IngestErrorCode as E

log = logging.getLogger("knot_rag.ingest.extraction")

PDF_MAGIC = b"%PDF-"
# Extraction output is part of the c1 contract: a different pypdf version may extract
# different text, which would require a new indexing_version (wbs2-handoff.md §5).
PINNED_PYPDF_VERSION = "6.17.0"


# pypdf bazı yazı tiplerinde "ti" ligatür glifini ToUnicode tablosu olmadan 8 / D / ) olarak çözer
# (applica8on, EncapsulaDon, Introduc)on). Kelime içinde küçük harflerle çevrili bu karakterler
# bozulma işaretidir; ")" kelime ortasında hiç meşru değildir.
_GARBLED_LIGATURE = re.compile(r"(?<=[a-z]{2})[8D)](?=[a-z]{2})")
GARBLED_PAGE_THRESHOLD = 3


def garbled_ligature_count(text: str) -> int:
    return len(_GARBLED_LIGATURE.findall(text))


def repair_garbled_ligatures(text: str) -> str:
    """Bozuk "ti" ligatürünü onarır: yalnızca bozulma eşiği aşılan sayfada, küçük harflerle çevrili
    8 / D / ) karakteri "ti" olur (applica8on → application). Poppler da aynı glifi çözemez
    (boşluk bırakır), bu yüzden onarım eşlemeyle yapılır."""
    if garbled_ligature_count(text) < GARBLED_PAGE_THRESHOLD:
        return text
    return _GARBLED_LIGATURE.sub("ti", text)


# Kurose-Ross slaytları (Computer Networks dersi, canlı test): Mac'ten aktarılan PDF'lerde her yazı tipi
# alt kümesi "ti" / "tt" ligatürünü başka bir karaktere eşler (rou4ng, conges=on, ac@on, des$na$on,
# Applica.on, liFle, be{er, h=ps). Aynı belgede aynı karakter bir yerde "ti", bir yerde "tt" olabilir.
# Onarım iki adımlıdır: (1) her geçişte, karakterden sonra gelen ek kelimeyi ele veriyorsa
# (‑on, ‑ng, ‑ple, ‑ve, ‑fier, ‑le, ‑er, ‑ed ...) karakter yerine ligatür yazılır; (2) belge içinde
# geçişlerinin çoğu "ti" gibi davranan karakter, küçük harfler arasındaki tüm geçişlerinde "ti" olur
# (u>liza>on, des$na$on). Türkçe harfler küçük harf sayılır; kesme işareti yalnızca "-on" ekinde onarılır.
_LOW = "a-zß-öø-ÿğış"
_NOT_STANDIN = rf"\s{_LOW}\-_/'’.,:;!?\"()\[\]"
_TI_TAIL = (r"(?:ons?|onal(?:ly)?|onless|ng|ngs|ple|plex\w*|ve|ves|vely|vity|c|cs|cal|fiers?|fy|fied|me|mes"
            r"|mate|ate|ates|ated|ating|al|ality|ze|zed|zation|ll|lity|nue|ny|re|nations?|stics|lization)")
_TI_STRICT = re.compile(rf"(?<=[{_LOW}]{{2}})([^{_NOT_STANDIN}])(?={_TI_TAIL}\b)")
# "ti" + "fi" tail: iden$fied, no$fication (normalize_page_text has already turned the ﬁ glyph into "fi").
_TI_FI_STRICT = re.compile(rf"(?<=[{_LOW}]{{2}})([^{_NOT_STANDIN}])(?=fi(?:ed|ers?|cations?|cally)\b)")
# ")" is never legitimate between lowercase letters and a "ti" ending (implementa)on); a page with fewer than
# GARBLED_PAGE_THRESHOLD hits is not caught by repair_garbled_ligatures, so the ending decides here.
_TI_PAREN = re.compile(rf"(?<=[{_LOW}]{{2}})\)(?={_TI_TAIL}\b)")
_TI_PUNCT = re.compile(rf"(?<=[{_LOW}]{{4}})[.’](?=ons?\b)")  # Applica.on, Applica’on
# "/" is a real character (TCP/IP, client/server), so it is repaired only before a telling ending:
# des/na/on, no/fy, conges/on, some/mes (Computer Networks Chapter 3, matching retest).
_TI_SLASH = re.compile(rf"(?<=[{_LOW}]{{2}})(?<!ed)/(?=(?:ons?|onal|onless|nations?|cations?|fy|fied|fication|ve|ves|vely|ple|plex\w*"
                       rf"|mes?|ng|ngs)\b)")
_TT_STRICT = re.compile(rf"(?<=[{_LOW}][aeiou])([^{_NOT_STANDIN}])(?=(?:le|les|ler|er|ers|ered|ed|ing|lenecks?|ently)\b)")
# "tti": ge?ng, transmiTng, cuqng (getting, transmitting, cutting); "ti" ile karışmaması için kök listesi.
_TTI_STRICT = re.compile(rf"\b(ge|se|pu|cu|le|hi|ca|ba|be|fi|ne|wri|si|spli|qui|commi|emi|permi|submi|transmi|forge|upse)"
                         rf"[^{_NOT_STANDIN}](?=ngs?\b)")
_FT_STRICT = re.compile(rf"\b([oa]|so|le|shi|dra|cra|lo|li)[^{_NOT_STANDIN}](?=(?:en|er|ers|erward|ware)\b)")  # o@en, so9ware
_HTTP = re.compile(rf"\bh[^{_NOT_STANDIN}]p(?=s?:/)")
# Kod ve adreslerde gerçek işleç olan karakterler belge düzeyinde ya hiç onarılmaz (?a&b, x+y) ya da
# yalnızca ardından "ti" ile süren bir ek gelince onarılır (u=lization evet, seq=x ve cked<cwnd hayır).
# Büyük harf belge düzeyinde onarılmaz (McKeown, NameValue); onu yalnızca yukarıdaki ek kuralları onarır.
_NEVER_LOOSE = set("&+#%")
_OPERATORS = set("=<>")
_TI_LIKE_AFTER = re.compile(r"(?:on|ng|ple|ve|me|c\b|ca|na|fi|fy|ty|mat|al|za|ll|cul|ci|li)")
STANDIN_MIN = 3
STANDIN_SHARE = 0.75


def _ti_standins(text: str) -> set[str]:
    seen: dict[str, list[int]] = {}
    for m in re.finditer(rf"(?<=[{_LOW}])([^{_NOT_STANDIN}])(?=[{_LOW}])", text):
        n = seen.setdefault(m.group(1), [0, 0])
        n[0] += 1
        n[1] += bool(_TI_LIKE_AFTER.match(text, m.end()))
    return {c for c, (n, ti) in seen.items()
            if n >= STANDIN_MIN and ti / n >= STANDIN_SHARE and c not in _NEVER_LOOSE and not c.isalpha()}


def _class(chars: set[str]) -> str:
    return "[" + "".join(map(re.escape, sorted(chars))) + "]"


def repair_ligature_standins(texts: list[str]) -> list[str]:
    """Bir belgenin sayfalarında "ti"/"tt" ligatürü yerine çıkmış karakterleri onarır (rou4ng → routing,
    liFle → little, h=ps:// → https://). Ligatürle karışmayan metin değişmez."""
    standins = _ti_standins("\n".join(texts))
    plain, ops = standins - _OPERATORS, standins & _OPERATORS
    loose = []
    if plain:
        loose.append(re.compile(rf"(?<=[{_LOW}]){_class(plain)}(?=[{_LOW}])"))
    if ops:
        loose.append(re.compile(rf"(?<=[{_LOW}]){_class(ops)}(?={_TI_LIKE_AFTER.pattern}[{_LOW}])"))
    # Word-initial "ti" (time, timeout, timer): only for a character the document uses as a "ti" stand-in.
    initial = re.compile(rf"(?<!\w)({_class(plain)})(?=me(?:s|r|rs|out|outs|stamps?)?\b)") if plain else None
    out = []
    for text in texts:
        text = _TI_FI_STRICT.sub("ti", text)
        text = _TI_PAREN.sub("ti", text)
        if initial:
            text = initial.sub("ti", text)
        text = _TTI_STRICT.sub(lambda m: m.group(1) + "tti", text)
        text = _TI_STRICT.sub("ti", _TI_STRICT.sub("ti", text))  # twice: desKnaKon → desKnation → destination
        text = _TI_PUNCT.sub("ti", text)
        text = _TI_SLASH.sub("ti", _TI_SLASH.sub("ti", text))  # twice: des/na/on → des/nation → destination
        text = _TT_STRICT.sub("tt", text)
        text = _FT_STRICT.sub(lambda m: m.group(1) + "ft", text)
        text = _HTTP.sub("http", text)
        for pattern in loose:
            text = pattern.sub("ti", text)
        out.append(text)
    return out


# Ders slaytlarının her sayfasında tekrar eden son satır ("Transport Layer 3", "Network Layer 4-12")
# yanıt kanıtına, alıntıya ve seslendirmeye karışıyor. Sayfaların en az yarısında (rakamlar
# yok sayılarak) aynı olan kısa son satır alt bilgi sayılır ve metinden çıkarılır.
FOOTER_MIN_PAGES = 3
FOOTER_MIN_SHARE = 0.5
FOOTER_MAX_CHARS = 60
_DIGITS = re.compile(r"\d+")


def _footer_key(line: str) -> str:
    return _DIGITS.sub("#", line.strip().lower())


def strip_repeated_footers(texts: list[str]) -> list[str]:
    nonempty = [t for t in texts if t]
    if len(nonempty) < FOOTER_MIN_PAGES:
        return texts
    last = {}
    for t in nonempty:
        line = t.rstrip().split("\n")[-1]
        if 0 < len(line) <= FOOTER_MAX_CHARS and "\n" in t.strip():
            last.setdefault(_footer_key(line), 0)
            last[_footer_key(line)] += 1
    repeated = {k for k, n in last.items() if n / len(nonempty) >= FOOTER_MIN_SHARE}
    if not repeated:
        return texts
    out = []
    for t in texts:
        lines = t.rstrip().split("\n")
        if t and len(lines) > 1 and _footer_key(lines[-1]) in repeated and len(lines[-1]) <= FOOTER_MAX_CHARS:
            t = "\n".join(lines[:-1]).rstrip()
        out.append(t)
    return out


@dataclass(frozen=True)
class ExtractedDocument:
    page_texts: list[str]  # normalized, physical page order; "" for pages without text
    empty_pages: int
    ocr_pages: tuple[int, ...] = ()  # 1-based pages whose text came from OCR, not from the file
    # Page-level mode only: one entry per page ("layer" | "ocr"), and why each sparse/garbled page was decided.
    page_sources: tuple[str, ...] = ()
    decisions: tuple[PageDecision, ...] = ()

    @property
    def page_count(self) -> int:
        return len(self.page_texts)

    @property
    def warnings(self) -> list[str]:
        out = [f"PAGES_WITHOUT_TEXT:{self.empty_pages}"] if self.empty_pages else []
        if self.ocr_pages:
            out.append("OCR_PAGES:" + ",".join(str(p) for p in self.ocr_pages))
        return out


def _open(data: bytes) -> pypdf.PdfReader:
    try:
        reader = pypdf.PdfReader(io.BytesIO(data), strict=False)
    except FileNotDecryptedError as exc:
        raise IngestFailure(E.ENCRYPTED_PDF, "The PDF is password protected.") from exc
    except Exception as exc:  # pypdf raises many types for malformed files
        raise IngestFailure(E.CORRUPT_PDF, "The PDF could not be parsed.") from exc
    if reader.is_encrypted:
        try:
            decrypted = reader.decrypt("")  # permissions-only encryption has an empty user password
        except Exception as exc:  # unsupported algorithm / missing crypto backend
            raise IngestFailure(E.ENCRYPTED_PDF, "The PDF is encrypted.") from exc
        if decrypted == pypdf.PasswordType.NOT_DECRYPTED:
            raise IngestFailure(E.ENCRYPTED_PDF, "The PDF is password protected.")
    return reader


def _page_area(page) -> float | None:
    try:
        box = page.mediabox
        return abs(float(box.width) * float(box.height)) or None
    except Exception:  # a page without a usable box is classified at the reference size
        return None


def _ocr_page_level(data: bytes, texts: list[str], garbled: list[int], areas: list[float | None], ocr: OcrOptions):
    """Phase H. Clean pages keep their text untouched; sparse and garbled pages are OCRed and decided
    one by one (knot_ingest.pages.choose). Returns (texts, ocr pages, page sources, decisions)."""
    t = ocr.thresholds or DEFAULT_THRESHOLDS
    classes = [classify_page(text, g, a, t) for text, g, a in zip(texts, garbled, areas)]
    vocab = vocabulary([text for text, c in zip(texts, classes) if c is PageClass.CLEAN])
    wanted = [n for n, c in enumerate(classes, start=1) if c is not PageClass.CLEAN][:ocr.max_pages]
    recognised: dict[int, str] = {}
    if wanted:
        try:
            recognised = ocr.run(data, wanted, ocr.languages, ocr.dpi)
        except Exception as exc:  # missing program or package, bad configuration: keep every text layer
            log.warning("ingest.ocr.unavailable", extra={"error": type(exc).__name__})
    log.info("ingest.pages.classified", extra={
        "pages": len(texts), "clean": classes.count(PageClass.CLEAN), "sparse": classes.count(PageClass.SPARSE),
        "garbled": classes.count(PageClass.GARBLED), "ocr_attempted": len(wanted),
        "ocr_skipped_over_limit": len(classes) - classes.count(PageClass.CLEAN) - len(wanted)})
    out = list(texts)
    sources = [LAYER] * len(texts)
    decisions: list[PageDecision] = []
    for number in wanted:
        decision = choose(number, classes[number - 1], texts[number - 1], normalize_page_text(recognised.get(number, "")), vocab, t)
        decisions.append(decision)
        if decision.source == OCR:
            out[number - 1] = normalize_page_text(recognised[number])
            sources[number - 1] = OCR
    return out, [d.page for d in decisions if d.source == OCR], tuple(sources), tuple(decisions)


def extract_pdf(data: bytes, *, max_pages: int, max_empty_page_ratio: float, ocr: OcrOptions | None = None,
                transcribe=None) -> ExtractedDocument:
    if not data.startswith(PDF_MAGIC):
        raise IngestFailure(E.UNSUPPORTED_FORMAT, "The file is not a PDF.")
    reader = _open(data)
    try:
        page_count = len(reader.pages)
    except FileNotDecryptedError as exc:
        raise IngestFailure(E.ENCRYPTED_PDF, "The PDF is password protected.") from exc
    except Exception as exc:
        raise IngestFailure(E.CORRUPT_PDF, "The PDF page tree could not be read.") from exc
    if page_count > max_pages:
        raise IngestFailure(E.TOO_LARGE, f"The PDF has {page_count} pages; the limit is {max_pages}.")
    if page_count == 0:
        raise IngestFailure(E.EMPTY_DOCUMENT, "The PDF has no pages.")

    texts: list[str] = []
    garbled: list[int] = []
    areas: list[float | None] = []
    for number, page in enumerate(reader.pages, start=1):
        try:
            raw = page.extract_text() or ""
        except FileNotDecryptedError as exc:
            raise IngestFailure(E.ENCRYPTED_PDF, "The PDF is password protected.") from exc
        except Exception as exc:
            raise IngestFailure(E.CORRUPT_PDF, f"Page {number} could not be read.") from exc
        garbled.append(garbled_ligature_count(raw))
        areas.append(_page_area(page))
        raw = repair_garbled_ligatures(raw)
        texts.append(normalize_page_text(raw))

    repaired = strip_repeated_footers(repair_ligature_standins(texts))
    page_level = ocr is not None and ocr.pages
    # Page-level OCR judges the text layer as the PDF gives it: a half-repaired page would look good enough
    # to keep. Pages that then stay with the layer get the repaired text.
    texts = strip_repeated_footers(texts) if page_level else repaired
    empty = sum(1 for t in texts if not t)
    ocr_done: list[int] = []
    sources: tuple[str, ...] = ()
    decisions: tuple[PageDecision, ...] = ()
    if page_level:
        texts, ocr_done, sources, decisions = _ocr_page_level(data, texts, garbled, areas, ocr)
        texts = [repaired[i] if sources[i] == LAYER else text for i, text in enumerate(texts)]
        empty = sum(1 for t in texts if not t)
    elif ocr is not None and empty / page_count > max_empty_page_ratio and empty <= ocr.max_pages:
        # Only a document that would be refused gets OCR, so documents that work today keep their text.
        wanted = [n for n, t in enumerate(texts, start=1) if not t]
        try:
            recognised = ocr.run(data, wanted, ocr.languages, ocr.dpi)
        except Exception as exc:  # missing program, bad configuration: fall through to the usual refusal
            log.warning("ingest.ocr.unavailable", extra={"error": type(exc).__name__})
            recognised = {}
        for number, raw in recognised.items():
            clean = normalize_page_text(raw)
            if clean:
                texts[number - 1] = clean
                ocr_done.append(number)
        empty = sum(1 for t in texts if not t)
    wanted = pages_to_read(texts) if transcribe is not None else []
    if wanted:
        read = {n: normalize_page_text(t) for n, t in transcribe(data, wanted).items()}
        read = {n: t for n, t in read.items() if t}
        if read:
            sources = tuple(OCR if n in read else (sources[n - 1] if sources else LAYER)
                            for n in range(1, page_count + 1))
            texts = [read.get(n, t) for n, t in enumerate(texts, start=1)]
            ocr_done = sorted(set(ocr_done) | set(read))
            empty = sum(1 for t in texts if not t)
    if empty / page_count > max_empty_page_ratio:
        raise IngestFailure(E.NO_TEXT_LAYER, f"No extractable text on {empty} of {page_count} pages.")
    if empty == page_count:
        raise IngestFailure(E.EMPTY_DOCUMENT, "The PDF contains no readable text.")
    log.info("ingest.extracted", extra={"page_count": page_count, "empty_pages": empty,
                                        "characters": sum(len(t) for t in texts)})
    return ExtractedDocument(page_texts=texts, empty_pages=empty, ocr_pages=tuple(sorted(ocr_done)),
                             page_sources=sources, decisions=decisions)
