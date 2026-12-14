import RichText from "./RichText";

// Cevap metni + desteksiz cümle işareti. Yalnızca sunucunun kaynakla karşılaştırma sonucundan beslenir;
// yüzde ya da puan yok, yalnızca sayım. Desteksiz = kaynakta karşılığı bulunamayan cümle.
export const unsupportedTexts = (claims) =>
  (claims || []).filter((c) => (c.support?.label ?? c.support) === "UNSUPPORTED" && c.text).map((c) => String(c.text).trim());

export default function AnswerText({ text, claims, className, onCite }) {
  const checked = (claims || []).filter((c) => c.support);
  const missing = unsupportedTexts(claims);
  return (
    <>
      <RichText className={className} text={text} onCite={onCite} marks={missing} />
      {missing.length > 0 && (
        <p className="claim-summary" role="note">
          {checked.length} cümleden {checked.length - missing.length}’i kaynakta bulundu · {missing.length} cümle doğrulanamadı.
          Alt çizgili cümleler için kaynakta karşılık bulunamadı.
        </p>
      )}
    </>
  );
}
