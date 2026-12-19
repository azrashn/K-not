import RichText from "./RichText";

// Cevap metni + desteksiz cümle işareti (Ö1 sözleşmesi: sentence_support / sentence_support_summary).
// Yalnızca UNSUPPORTED cümle işaretlenir; sayılar sunucudan gelir, yüzde ya da puan yok.
// Alan yoksa (eski mesaj, model cevabı olmayan yanıt) cevap düz gösterilir.
export const unsupportedTexts = (sentences) =>
  (Array.isArray(sentences) ? sentences : []).filter((s) => s?.label === "UNSUPPORTED" && s.text).map((s) => String(s.text));

export default function AnswerText({ text, sentences, summary, className, onCite }) {
  const missing = unsupportedTexts(sentences);
  const showSummary = Array.isArray(sentences) && sentences.length > 0 && summary && summary.total > 0;
  return (
    <>
      <RichText className={className} text={text} onCite={onCite} marks={missing} />
      {showSummary && (
        <p className="claim-summary" role="note">
          {summary.total} cümleden {summary.found} tanesi kaynakta bulundu.
          {summary.not_compared > 0 && ` ${summary.not_compared} cümle karşılaştırılamadı.`}
          {missing.length > 0 && ` Alt çizgili ${missing.length} cümle için kaynakta karşılık bulunamadı.`}
        </p>
      )}
    </>
  );
}
