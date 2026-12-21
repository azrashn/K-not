import { useState } from "react";
import RichText from "../../components/RichText";

export const watchLabel = {
  WATCHED: "İlgili aralık izlendi",
  PARTIALLY_WATCHED: "İlgili aralık kısmen izlendi",
  UNWATCHED: "İlgili aralık izlenmedi",
  UNKNOWN: "İzleme kaydı bilinmiyor",
};

// Kaynaktan alınan metin: yeniden akıtılır (PDF satır sonları), uzunsa katlanır.
export function CopyButton({ text, onError }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="tool-btn"
      aria-label={done ? "Kopyalandı" : "Yanıtı kopyala"}
      title={done ? "Kopyalandı" : "Kopyala"}
      onClick={() =>
        navigator.clipboard
          .writeText(text)
          .then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          })
          .catch(onError)
      }
    >
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden focusable="false">
        {done ? (
          <path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M10.5 3.5v-.2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </>
        )}
      </svg>
    </button>
  );
}

export function QuoteBlock({ text, label, note }) {
  const [open, setOpen] = useState(false);
  const clean = String(text ?? "").replace(/(\p{L})-\n(\p{L})/gu, "$1$2");
  const long = clean.length > 420;
  return (
    <blockquote className="quote-block" data-collapsed={long && !open ? "true" : undefined} title={note}>
      <span className="quote-label">{label}</span>
      <RichText className="answer-text" text={clean} />
      {long && (
        <button type="button" className="quote-more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Daha az göster ▴" : "Devamını göster ▾"}
        </button>
      )}
    </blockquote>
  );
}

// Öneri düğmesi etiketi tek başına soru olmaz: arama bir konu ister. Açık materyalin adı (ve sayfa) soruya eklenir.
export function suggestionQuestions(selected, viewport) {
  const title = (selected?.title || "").replace(/\.[a-z0-9]{2,4}$/i, "").trim();
  const page = viewport?.page ?? viewport?.location?.page;
  const where = title ? `${title}${page ? `, sayfa ${page}` : ""}` : "";
  const about = where ? ` (${where})` : "";
  return [
    { label: "Bu bölümü adım adım açıkla", text: `Bu bölümü adım adım açıkla${about}` },
    { label: "Bir örnek göster", text: `Bu bölümdeki konu için bir örnek göster${about}` },
    { label: "Kaynakları karşılaştır", text: `Bu konu hakkında kaynakları karşılaştır${about}` },
  ];
}

// Cevabın "Kaynaklar" listesi: metinde kullanılan ya da [n] ile anılanlar; hiçbiri yoksa hepsi.
export function shownSources(t) {
  const evidence = t.evidence || [],
    used = t.retrieval?.used_source_ids || [],
    cited = new Set([...String(t.answer || "").matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1]))),
    primary = evidence.filter((e) => used.includes(e.id) || cited.has(Number(e.n)));
  return primary.length ? primary : evidence;
}
