import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api/endpoints";
import { videoErrorText } from "../lib/video";
import { userScopedKey } from "../api/session";
import { matchPrevious, similarity, wordDiff } from "../lib/self-check-compare";
import Choices from "./Choices";

const MAX_CHARS = 4000;
const TERMS_SHOWN = 4;
// Sözcük farkı yalnızca birbirine çok benzeyen cümlelerde işaretlenir; uzak cümlelerde okunmaz olur.
const DIFF_MIN = 0.6;
const CONFIDENCE = [["sure", "Eminim"], ["guess", "Tahmin ettim"]];
// Etiket yalnızca kayıtlı kaynakla karşılaştırmanın sonucudur; not ya da puan değildir.
const LABELS = {
  IN_SOURCE: { text: "Kaynakta var", tone: "ok", count: "kaynakta var" },
  PARTIAL: { text: "Kısmen", tone: "warn", count: "kısmen" },
  NOT_IN_SOURCE: { text: "Kaynakta yok", tone: "none", count: "kaynakta yok" },
  CONFLICTS: { text: "Kaynakla çelişiyor", tone: "no", count: "çelişiyor" },
  UNCHECKED: { text: "Karşılaştırılamadı", tone: "none", count: "karşılaştırılamadı" },
};
const ORDER = ["IN_SOURCE", "PARTIAL", "NOT_IN_SOURCE", "CONFLICTS", "UNCHECKED"];
const draftKey = (courseId) => userScopedKey(`knot-self-check-draft-${courseId}`);
const SKIP_REASONS = { QUESTION: "soru", OPINION: "görüş", TOO_SHORT: "çok kısa" };

const clock = (ms) => {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const place = (l = {}) =>
  l.page != null ? `Sayfa ${l.page}` : l.slide != null ? `Slayt ${l.slide}` : l.start_ms != null ? clock(l.start_ms) : "";

const ROLE_TR = {
  client: "istemci", server: "sunucu", sender: "gönderici", receiver: "alıcı", source: "kaynak",
  destination: "hedef", parent: "üst düğüm", child: "alt düğüm", producer: "üretici", consumer: "tüketici",
  caller: "çağıran", callee: "çağrılan", master: "ana", slave: "bağımlı",
};
const role = (r) => ROLE_TR[r] || r;

// Kontrol edilecek iddia çıkmadıysa öğrenciye ne yazacağı söylenir; tek bir terim yazdıysa o terim sorulur.
function emptyNote(skipped = []) {
  if (!skipped.length || skipped.some((s) => s.reason !== "TOO_SHORT"))
    return "Kontrol edilecek bir iddia bulunamadı. Bilgi veren, tam cümleler yaz; soru ve görüş cümleleri kontrol edilmez.";
  const term = skipped.length === 1 ? skipped[0].text.replace(/[.!…\s]+$/, "") : "";
  const ask = term && term.split(/\s+/).length <= 3 ? `“${term}” hakkında ne biliyorsun?` : "Yazdıkların kontrol edilemeyecek kadar kısa.";
  return `${ask} Ne yaptığını ya da nasıl çalıştığını tam cümlelerle yaz.`;
}

function conflictNote(c) {
  if (!c) return "";
  if (c.kind === "NUMBER") return `Sayı farklı: sen ${c.claim.join(", ")} yazdın, kaynakta ${c.source.join(", ")} geçiyor.`;
  if (c.kind === "ANTONYM") return `Kaynakta zıt ifade var: sen “${c.claim[0]}” yazdın, kaynakta “${c.source[0]}” geçiyor.`;
  if (c.kind === "DIRECTION")
    return `Kaynakta yön ters: kaynakta ${role(c.source[0])} → ${role(c.source[1])}, sen ${role(c.claim[0])} → ${role(c.claim[1])} yazdın.`;
  if (c.kind === "COMPARISON") return "Kaynakta karşılaştırma ters yazılmış.";
  return c.claim_negated
    ? "Senin cümlen olumsuz, kaynaktaki cümle olumlu."
    : "Senin cümlen olumlu, kaynaktaki cümle olumsuz.";
}

// Önceki denemedeki cümle ve (etiket ya da metin değiştiyse) "Önce → Şimdi".
function Change({ before, claim }) {
  if (!before || (before.text === claim.text && before.label === claim.label)) return null;
  const rewritten = before.text !== claim.text;
  const diff = rewritten && similarity(before.text, claim.text) >= DIFF_MIN ? wordDiff(before.text, claim.text) : null;
  const marked = (list) =>
    list.map((w, i) => (
      <span key={i}>
        {i > 0 && " "}
        {w.changed ? <mark className="self-check-diff">{w.word}</mark> : w.word}
      </span>
    ));
  return (
    <div className="self-check-change">
      {before.label !== claim.label && (
        <p>
          Önce: <b>{(LABELS[before.label] || LABELS.UNCHECKED).text}</b> → Şimdi: <b>{(LABELS[claim.label] || LABELS.UNCHECKED).text}</b>
        </p>
      )}
      {rewritten && <p>Önceki cümlen: {diff ? marked(diff.before) : before.text}</p>}
      {diff && <p>Şimdiki cümlen: {marked(diff.after)}</p>}
    </div>
  );
}

// "Kendin Anlat": öğrencinin kendi cümleleri iddialara bölünür ve her biri ders materyalleriyle
// karşılaştırılır. Sonuç bir not değil, kayıtlı kaynakla sözcük/sayı karşılaştırmasıdır; doğruluk kanıtı sayılmaz.
export default function SelfCheck({ courseId, onOpenSource, openSource = null }) {
  // Yazılan metin bu tarayıcıda taslak olarak tutulur; sayfadan çıkınca kaybolmaz.
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(draftKey(courseId)) || "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    try {
      if (text) localStorage.setItem(draftKey(courseId), text);
      else localStorage.removeItem(draftKey(courseId));
    } catch {
      /* depolama kapalı: taslak tutulmaz */
    }
  }, [text, courseId]);
  // Varsayılan kapsam: ekranda açık olan kaynak ("o kaynaktan aklımda kalanlar"). Kaynak yoksa tüm ders.
  const [scope, setScope] = useState("open");
  const [picked, setPicked] = useState([]);
  const [materials, setMaterials] = useState([]);
  useEffect(() => {
    let alive = true;
    Promise.resolve(api.knowledgeMaterials?.(courseId))
      .then((r) => alive && setMaterials((r?.materials || []).filter((m) => m.status === "READY")))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [courseId]);
  const useOpen = Boolean(openSource) && scope === "open";
  const usePick = scope === "pick" && picked.length > 0;
  const choice = useOpen ? "open" : scope === "pick" ? "pick" : "course";
  const [state, setState] = useState({ status: "idle" });
  const area = useRef(null);
  const abort = useRef(null);
  const areaId = useId();
  const hintId = useId();
  // "Eminim / Tahmin ettim": öğrencinin kendi işareti; isteğe bağlı, gönderince sıfırlanır.
  const [confidence, setConfidence] = useState(null);
  // Başlamak için birkaç çapa kelime; bulunamazsa satır hiç görünmez.
  const [terms, setTerms] = useState([]);
  const [termStart, setTermStart] = useState(0);
  const scopeIds = useOpen ? [openSource.id] : usePick ? picked : null;
  const scopedKey = scopeIds ? scopeIds.join(",") : null;
  const checked = state.status === "ready";
  useEffect(() => {
    const controller = new AbortController();
    setTerms([]);
    setTermStart(0);
    Promise.resolve(api.selfCheckTerms?.(courseId, scopeIds ? { material_ids: scopeIds } : {}, controller.signal))
      .then((r) => !controller.signal.aborted && setTerms(Array.isArray(r?.terms) ? r.terms : []))
      .catch(() => {});
    return () => controller.abort();
    // İlk kontrolden sonra yeniden istenir: materyaller o sırada arama dizinine girmiş olur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, scopedKey, checked]);
  const shownTerms = terms.slice(termStart, termStart + TERMS_SHOWN);

  useEffect(() => () => abort.current?.abort(), []);
  // Materyaller ilk kullanımda arama dizinine alınır (dakikalar sürebilir): panel hazır olmadan başlat.
  useEffect(() => {
    Promise.resolve(api.selfCheckPrepare?.(courseId)).catch(() => {});
  }, [courseId]);
  // Başka bir derse geçilirse önceki dersin sonucu gösterilmez.
  useEffect(() => {
    abort.current?.abort();
    setState({ status: "idle" });
  }, [courseId]);

  // İpucu kelimesi metnin sonuna eklenir; öğrenci cümlesini oradan sürdürür.
  function insert(term) {
    setText((t) => (t && !/\s$/.test(t) ? `${t} ${term}` : `${t}${term}`).slice(0, MAX_CHARS));
    area.current?.focus();
  }
  const empty = !text.trim();
  const loading = state.status === "loading";
  // Beklerken gerçek durum: kaç materyal henüz hazırlanıyor?
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (!loading) {
      setPending(0);
      return undefined;
    }
    let alive = true;
    const poll = () =>
      Promise.resolve(api.selfCheckReadiness?.(courseId))
        .then((r) => alive && setPending(Number(r?.pending) || 0))
        .catch(() => {});
    const first = setTimeout(poll, 3000);
    const timer = setInterval(poll, 6000);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [loading, courseId]);

  async function run() {
    if (empty || loading) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const sent = text;
    const scoped = useOpen
      ? { id: openSource.id, ids: [openSource.id], title: openSource.title }
      : usePick
        ? { id: scopedKey, ids: picked, title: materials.filter((m) => picked.includes(m.id)).map((m) => m.title).join(", ") }
        : null;
    const sure = confidence;
    // Aynı kapsamdaki önceki sonuç, "Önce → Şimdi" için tutulur.
    const last = state.status === "ready" ? state : state.last;
    const before = last && last.scoped?.id === scoped?.id ? last.result.claims : undefined;
    setState({ status: "loading" });
    try {
      const result = await api.selfCheck(
        courseId,
        { text: sent, ...(scoped ? { material_ids: scoped.ids } : {}) },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setState({ status: "ready", result, sent, scoped, sure, before });
        setConfidence(null);
      }
    } catch (e) {
      if (e?.name !== "AbortError" && !controller.signal.aborted) {
        setState({ status: "error", message: videoErrorText(e), last });
        area.current?.focus();
      }
    }
  }

  // "Kalan N iddiayı kontrol et": aynı metnin sonraki iddiaları; önceki sonuçlar korunur.
  async function more() {
    if (state.status !== "ready" || loading) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const { result: prev, sent, scoped, sure, before } = state;
    const kept = { sent, scoped, sure, before };
    setState({ status: "loading", keep: { result: prev, ...kept } });
    try {
      const next = await api.selfCheck(
        courseId,
        { text: sent, offset: prev.next_offset, ...(scoped ? { material_ids: scoped.ids } : {}) },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const sum = { ...prev.summary };
      for (const k of Object.keys(next.summary)) sum[k] = (sum[k] || 0) + next.summary[k];
      setState({ status: "ready", ...kept, result: { ...next, claims: [...prev.claims, ...next.claims], skipped: prev.skipped, summary: sum } });
    } catch (e) {
      if (e?.name !== "AbortError" && !controller.signal.aborted) {
        setState({ status: "ready", ...kept, result: prev, moreError: videoErrorText(e) });
      }
    }
  }

  const [only, setOnly] = useState("ALL");
  const shown = state.status === "loading" ? state.keep : state.status === "ready" ? state : null;
  const sentLower = (shown?.sent || "").toLocaleLowerCase("tr");
  const missingTerms = terms.filter((t) => !sentLower.includes(String(t).toLocaleLowerCase("tr"))).slice(0, 8);
  const result = shown ? shown.result : null;
  const summary = result?.summary;
  const parts = summary ? ORDER.filter((k) => summary[k] > 0) : [];
  const previous = result && shown.before ? matchPrevious(result.claims, shown.before) : [];
  // Cümleyi metin kutusunda seçip öğrenciyi oraya götürür.
  function edit(claim) {
    const box = area.current;
    if (!box) return;
    box.focus();
    const at = text.indexOf(claim.text);
    if (at >= 0) box.setSelectionRange(at, at + claim.text.length);
    box.scrollIntoView?.({ block: "nearest" });
  }
  return (
    <div className="self-check">
      <div className="self-check-steps">
        <p><b>1</b> Konuyu kendi cümlelerinle yaz</p>
        <p><b>2</b> Her iddia kaynakla karşılaştırılır</p>
        <p><b>3</b> Kaynağa bak, düzelt, tekrar dene</p>
      </div>
      <Choices
        label="Neye göre kontrol edilsin?"
        variant="cards"
        disabledIds={openSource ? [] : ["open"]}
        value={choice}
        onChange={setScope}
        options={[
          ["open", openSource ? `Açık kaynaktan aklımda kalanlar: ${openSource.title}` : "Açık kaynaktan aklımda kalanlar (önce soldan hazır bir kaynak aç)"],
          ["course", "Tüm ders kaynakları"],
          ["pick", "Seçtiğim kaynaklar"],
        ]}
      />
      {choice === "pick" && (
        <Choices label="Kaynaklar (seçmezsen tüm ders)" multiple value={picked} onChange={setPicked} options={materials.map((m) => [m.id, m.title])} />
      )}
      <label htmlFor={areaId} className="self-check-label">
        Konuyu kendi cümlelerinle yaz
      </label>
      {shownTerms.length > 0 && (
        <div className="self-check-terms">
          <span>İpucu (kullanman şart değil):</span>
          <ul aria-label="Çapa kelimeler">
            {shownTerms.map((t) => (
              <li key={t}>
                <button type="button" title="Metne ekle" onClick={() => insert(t)}>{t}</button>
              </li>
            ))}
          </ul>
          {terms.length > TERMS_SHOWN && (
            <button
              type="button"
              className="product-link"
              onClick={() => setTermStart((s) => (s + TERMS_SHOWN < terms.length ? s + TERMS_SHOWN : 0))}
            >
              Farklı terimler göster
            </button>
          )}
        </div>
      )}
      <textarea
        id={areaId}
        ref={area}
        className="self-check-area"
        rows={7}
        maxLength={MAX_CHARS}
        value={text}
        aria-describedby={hintId}
        placeholder="Örn. TCP bağlantı kurulumunda üç yollu el sıkışma kullanılır…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            void run();
          }
        }}
      />
      <div className="self-check-confidence" role="group" aria-label="Yazdıklarından ne kadar eminsin? (isteğe bağlı)">
        <span>Ne kadar eminsin? (isteğe bağlı)</span>
        {CONFIDENCE.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="board-control"
            aria-pressed={confidence === id}
            onClick={() => setConfidence((c) => (c === id ? null : id))}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="self-check-bar">
        <span id={hintId} className="self-check-count">
          {text.length}/{MAX_CHARS}
        </span>
        <button type="button" className="board-control" onClick={run} disabled={empty || loading} aria-busy={loading}>
          {loading ? "Kontrol ediliyor…" : "Kontrol et"}
        </button>
      </div>

      {state.status === "error" && (
        <p role="alert" className="product-error">
          {state.message} Yazdığın metin korundu.
        </p>
      )}
      {loading && (
        <p role="status" className="product-note">
          Cümlelerin ders materyalleriyle karşılaştırılıyor…
          {pending > 0 && ` ${pending} materyal ilk kez hazırlanıyor; bu bir kez birkaç dakika sürebilir.`}
        </p>
      )}

      {result && (
        <section className="self-check-result" aria-label="Kontrol sonucu">
          {summary.total === 0 ? (
            <p role="status" className="product-note">
              {emptyNote(result.skipped)}
            </p>
          ) : (
            <p role="status" className="self-check-summary">
              <span>Yazdığın {summary.total} iddia karşılaştırıldı: </span>
              {parts.map((k, i) => (
                <span key={k}>
                  {i > 0 && ", "}
                  <b>{summary[k]}</b> {LABELS[k].count}
                </span>
              ))}
            </p>
          )}
          {summary.total > 0 && (
            <>
              <div className="self-check-bar-stack" role="img" aria-label="Karşılaştırma sonuçlarının dağılımı (sayım, not değil)">
                {parts.map((k) => (
                  <span key={k} data-tone={LABELS[k].tone} data-label={k} style={{ flexGrow: summary[k] }} title={`${summary[k]} ${LABELS[k].count}`} />
                ))}
              </div>
              <div className="self-check-filter" role="group" aria-label="Sonuçları süz">
                {["ALL", ...parts].map((k) => (
                  <button key={k} type="button" className="board-control" aria-pressed={only === k} onClick={() => setOnly(k)}>
                    {k === "ALL" ? `Hepsi (${summary.total})` : `${LABELS[k].text} (${summary[k]})`}
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="product-note self-check-scope-note">
            Kapsam: {shown.scoped ? <b>{shown.scoped.title}</b> : "tüm ders kaynakları"}
          </p>
          {shown.sent !== text && (
            <p className="product-note">Metni değiştirdin; bu sonuç önceki metne aittir. Yeniden kontrol et.</p>
          )}
          {summary.total > 0 && (
            <p className="product-note">
              Bu bir not değildir. Yalnızca yazdığın cümlelere bakar; konunun tamamını anlattığını göstermez. Sözcük, sayı
              ve olumsuzluk karşılaştırmasıdır; iddianın doğru olduğunu kanıtlamaz.
            </p>
          )}
          {result.remaining > 0 && (
            <div className="self-check-more">
              <p className="product-note">Metinde {result.remaining} iddia daha var; ilk {result.claims.length} iddia kontrol edildi.</p>
              <button type="button" className="board-control" onClick={more} disabled={loading}>
                {loading ? "Kontrol ediliyor…" : `Kalan ${result.remaining} iddiayı kontrol et`}
              </button>
              {state.moreError && <p role="alert" className="product-error">{state.moreError}</p>}
            </div>
          )}
          {summary.total > 0 && (
            <ol className="self-check-list">
              {result.claims.map((c, i) => {
                const label = LABELS[c.label] || LABELS.UNCHECKED;
                if (only !== "ALL" && c.label !== only) return null;
                return (
                  <li key={i} data-label={c.label}>
                    <div className="self-check-row">
                      <span className="board-badge self-check-badge" data-tone={label.tone}>
                        {label.text}
                      </span>
                      <span className="self-check-claim">{c.text}</span>
                    </div>
                    <Change before={previous[i]} claim={c} />
                    {shown.sure === "sure" && c.label === "CONFLICTS" && (
                      <p className="self-check-note self-check-sure">Emindin, ama bu cümle kaynakla çelişiyor.</p>
                    )}
                    {c.translation?.method === "model" && c.translation.text && (
                      <p className="self-check-note">
                        Çeviri üzerinden karşılaştırıldı ({c.translation.to === "en" ? "İngilizce" : "Türkçe"}): “{c.translation.text}”
                      </p>
                    )}
                    {c.translation?.method === "dictionary" && (
                      <p className="self-check-note">Kaynak başka dilde; terimler sözlükle eşlenerek karşılaştırıldı.</p>
                    )}
                    {c.translated && !c.translation && (
                      <p className="self-check-note">
                        Metin ile kaynak farklı dillerde; yalnızca teknik terimler ({c.matched_terms.join(", ")}) karşılaştırıldı.
                      </p>
                    )}
                    {c.label === "NOT_IN_SOURCE" && (
                      <p className="self-check-note">
                        {c.related_only
                          ? "Bu iddia kaynakta aynen yok. Kaynağın aynı konuya en yakın cümlesi aşağıda; seninkiyle aynı şeyi söylemeyebilir, karşılaştır. Yanlış demek değil."
                          : "Bu iddia için materyallerinde kanıt bulunamadı. Yanlış demek değil."}
                      </p>
                    )}
                    {c.label === "NOT_IN_SOURCE" && c.missing_terms.length > 0 && (
                      <p className="self-check-note">
                        Nedeni: incelenen kaynak bölümlerinde şu sözcükler geçmiyor: {c.missing_terms.join(", ")}.
                      </p>
                    )}
                    {c.label === "CONFLICTS" && <p className="self-check-note">{conflictNote(c.conflict)}</p>}
                    {c.label === "PARTIAL" && (c.missing_terms.length > 0 || c.unmatched_numbers.length > 0) && (
                      <p className="self-check-note">
                        {c.missing_terms.length > 0 && `Kaynakta bulunamayan: ${c.missing_terms.join(", ")}. `}
                        {c.unmatched_numbers.length > 0 && `Kaynakta olmayan sayı: ${c.unmatched_numbers.join(", ")}.`}
                      </p>
                    )}
                    {c.label === "UNCHECKED" && (
                      <>
                        <p className="self-check-note">Bu cümle materyallerinle karşılaştırılamadı (kaynak başka dilde ya da çeviri yapılamadı). Yanlış demek değil.</p>
                      </>
                    )}
                    {c.note === "DIRECTION_UNCONFIRMED" && (
                      <p className="self-check-note">
                        Sözcükler kaynakta var, ama kimden kime olduğu (yön) kaynakta açıkça yazmıyor. Kaynağa bak.
                      </p>
                    )}
                    {c.partly_unchecked && (
                      <p className="self-check-note">Karşılaştırılabilen kısımlar kaynakta var; bir kısmı karşılaştırılamadı.</p>
                    )}
                    {c.parts?.length > 1 && (
                      <ul className="self-check-parts" aria-label="İddianın parçaları">
                        {c.parts.map((p, k) => {
                          const pl = LABELS[p.label] || LABELS.UNCHECKED;
                          return (
                            <li key={k}>
                              <span className="board-badge self-check-badge" data-tone={pl.tone}>{pl.text}</span>
                              <span>{p.text}</span>
                              {p.label === "CONFLICTS" && <small> {conflictNote(p.conflict)}</small>}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {c.meaning_warning && (
                      <p className="self-check-note self-check-meaning" role="note">
                        Anlam farklı olabilir, kaynağa bak: “{c.meaning_warning.quote}”
                      </p>
                    )}
                    {c.sources.map((s) => (
                      <div key={s.source_id} className="self-check-source">
                        <blockquote>“{s.quote}”</blockquote>
                        <button
                          type="button"
                          className="product-link"
                          onClick={() => onOpenSource({ material_id: s.material_id, id: s.source_id })}
                        >
                          Kaynağa git · {s.title}
                          {place(s.location) ? ` · ${place(s.location)}` : ""}
                        </button>
                      </div>
                    ))}
                    {["PARTIAL", "CONFLICTS", "NOT_IN_SOURCE"].includes(c.label) && (
                      <button type="button" className="board-control self-check-fix" onClick={() => edit(c)}>
                        Düzelt ve tekrar kontrol et
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {summary.total > 0 && missingTerms.length > 0 && (
            <div className="self-check-missing">
              <h3>Metninde geçmeyen önemli terimler</h3>
              <p className="product-note">Kaynağın öne çıkardığı terimlerden bunlar yazdığın metinde yok. Eksik listesi değildir; istersen bir sonraki denemene ekle.</p>
              <ul>
                {missingTerms.map((t) => (
                  <li key={t}>
                    <button type="button" onClick={() => insert(t)}>{t}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.skipped.length > 0 && (
            <details className="self-check-skipped">
              <summary>Kontrol edilmeyen {result.skipped.length} cümle</summary>
              <ul>
                {result.skipped.map((s, i) => (
                  <li key={i}>
                    {s.text} <span className="board-badge">{SKIP_REASONS[s.reason] || s.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
