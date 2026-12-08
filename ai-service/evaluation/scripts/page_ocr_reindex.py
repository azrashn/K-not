"""Phase H "after" measurement: re-index PDFs of a Chroma COPY with page-level OCR, then run retrieval_eval on it.

    python evaluation/scripts/page_ocr_reindex.py --storage <STORAGE_ROOT> --chroma-path <COPY of .chroma> \
        --ocr rapidocr --docs <document id>,<document id> [--report decisions.json]

It replaces, in the unified collection only (what the chat searches), the segments of each given PDF with segments
built from OCR-decided page texts, the same way the backend builds them (1,800-character pieces every 1,650, pages
read from an image carry `text_source: ocr`). Material id and version stay as they are, so the manifest the
evaluation builds still matches. NEVER point --chroma-path at the live index: the script refuses a path that does not
look like a copy (it must not be named `.chroma` and must differ from CHROMA_PATH).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

ENV = {  # same defaults as retrieval_eval.py (ADR-010 model)
    "RAG_AUTH_DISABLED": "true", "CHROMA_MODE": "persistent", "EMBEDDING_BACKEND": "sentence_transformers",
    "EMBEDDING_MODEL": "intfloat/multilingual-e5-small", "EMBEDDING_QUERY_PREFIX": "query: ",
    "EMBEDDING_DOCUMENT_PREFIX": "passage: ", "EMBEDDING_REVISION": "614241f622f53c4eeff9890bdc4f31cfecc418b3",
    "LLM_PROVIDER": "extractive",
}


def pieces(text: str, location: dict) -> list[dict]:
    return [{"text": text[i:i + 1800], "location": {**location, "char_start": i, "char_end": min(i + 1800, len(text))}}
            for i in range(0, len(text), 1650) if text[i:i + 1800].strip()]


def segments_for(material_id: str, version: str, pages: list[str], sources: tuple[str, ...]) -> list[dict]:
    out = []
    for number, text in enumerate(pages, start=1):
        where = {"kind": "page", "page": number}
        if sources and sources[number - 1] == "ocr":
            where["text_source"] = "ocr"
        got = pieces(text, where) or [{"text": "[Bu sayfada çıkarılabilir metin yok.]", "location": {"kind": "page", "page": number, "empty": True}}]
        out.extend(got)
    for s in out:
        key = material_id + version + json.dumps(s["location"], separators=(",", ":"), ensure_ascii=False) + s["text"]
        s["id"] = hashlib.sha256(key.encode("utf-8")).hexdigest()
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--storage", required=True)
    ap.add_argument("--chroma-path", required=True)
    ap.add_argument("--ocr", choices=["rapidocr", "tesseract"], default="rapidocr")
    ap.add_argument("--docs", required=True, help="comma separated document ids (storage/documents/<id>)")
    ap.add_argument("--report", default="")
    args = ap.parse_args()
    chroma = Path(args.chroma_path).resolve()
    if chroma.name == ".chroma" or str(chroma) == str(Path(os.environ.get("CHROMA_PATH", "")).resolve()):
        sys.exit("refusing: --chroma-path must be a COPY of the index, not the live .chroma folder")
    for k, v in ENV.items():
        os.environ.setdefault(k, v)

    import chromadb  # noqa: PLC0415
    from knot_ingest.extraction import extract_pdf  # noqa: PLC0415
    from knot_ingest.ocr import OcrOptions, runner_for  # noqa: PLC0415
    from knot_rag.bootstrap import build_components  # noqa: PLC0415
    from knot_rag.config import Settings  # noqa: PLC0415
    from knot_rag.unified import Material, Projection, Segment, UnifiedIndex  # noqa: PLC0415

    client = chromadb.PersistentClient(path=str(chroma))
    index = UnifiedIndex(build_components(Settings.from_env(), chroma_client=client), client=client)
    col = index.collection()
    report = []
    for doc in [d for d in args.docs.split(",") if d]:
        material_id = "pdf_" + doc
        rows = col.get(where={"$and": [{"material_id": material_id}, {"marker": True}]}, include=["metadatas"])
        if not rows["metadatas"]:
            print("not in the index:", doc)
            continue
        marker = rows["metadatas"][0]
        title = col.get(where={"$and": [{"material_id": material_id}, {"marker": False}]}, limit=1, include=["metadatas"])["metadatas"][0]["title"]
        data = (Path(args.storage) / "documents" / doc / "original.pdf").read_bytes()
        got = extract_pdf(data, max_pages=2000, max_empty_page_ratio=1.0,
                          ocr=OcrOptions(run=runner_for(args.ocr), pages=True, max_pages=100000, dpi=150))
        segs = segments_for(material_id, marker["version"], got.page_texts, got.page_sources)
        index.upsert(Projection(course_id=marker["course_id"],
                                material=Material(id=material_id, version=marker["version"], kind="PDF", title=title),
                                segments=[Segment(**s) for s in segs]))
        report.append({"document": doc, "title": title, "ocr_pages": list(got.ocr_pages),
                       "decisions": [d.log_fields() for d in got.decisions]})
        print(doc, title, "ocr pages:", list(got.ocr_pages))
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
