import { useState } from "react";
import { api } from "../api/endpoints";
import { videoErrorText } from "../lib/video";
import { locationLabel } from "../lib/source-label";
import { OPTION_LETTERS } from "../lib/exam";
import { RichInline } from "./RichText";
import KeyPoints from "./KeyPoints";

/** One exam question solved in place. The answer is saved like a practice answer. Only what the answer key
 *  really says is shown: no score, and an open or unmatched typed answer is never called wrong. */
export default function ExamAnswer({ courseId, question, navigate }) {
  const [answer, setAnswer] = useState(""),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const choices = question.options?.length > 0;
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResult(await api.answerQuiz(courseId, question.id, answer));
    } catch (err) {
      setError(videoErrorText(err));
    } finally {
      setBusy(false);
    }
  }
  const verdict = !result
    ? ""
    : result.score === 1
      ? "✓ Doğru"
      : result.score === 0
        ? choices ? "✗ Yanlış" : "✗ Eşleşmedi"
        : "Yanıtın kaydedildi";
  return (
    <div className="exam-answer">
      {!result ? (
        <form className="product-form" onSubmit={submit}>
          {choices ? (
            <fieldset>
              <legend className="sr-only">Yanıt seçenekleri</legend>
              {question.options.map((option, i) => (
                <label key={i} className="quiz-option">
                  <input type="radio" name={`exam-${question.id}`} value={i} checked={answer === String(i)} onChange={() => setAnswer(String(i))} />
                  <span>{OPTION_LETTERS[i]}) <RichInline text={option} /></span>
                </label>
              ))}
            </fieldset>
          ) : (
            <label>
              Yanıtın
              <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={2000} rows={4} />
            </label>
          )}
          {error && <p role="alert" className="product-error">{error}</p>}
          <button type="submit" className="exam-print" disabled={busy || !answer.trim()}>
            {busy ? "Yanıt kaydediliyor…" : "Yanıtı değerlendir"}
          </button>
        </form>
      ) : (
        <section aria-label="Sınav sorusu geri bildirimi">
          <p role="status"><strong>{verdict}</strong></p>
          <p className="product-note">{result.message}</p>
          {result.expected && <p><strong>Kaynakla eşleştirilen yanıt:</strong> {result.expected}</p>}
          {result.source?.location && (
            <p className="product-note">
              Kaynak: {[result.source.title, locationLabel(result.source.location)].filter(Boolean).join(" · ")}
            </p>
          )}
          {result.key_points?.length ? (
            <KeyPoints key={result.id} points={result.key_points} />
          ) : (
            result.quote && <blockquote>{result.quote}</blockquote>
          )}
          <div className="product-actions">
            <button type="button" className="product-link" onClick={() => navigate(`/dersler/${courseId}/calis`, { openSource: result.source })}>
              İlgili kaynağı aç →
            </button>
            <button type="button" className="product-link" onClick={() => { setResult(null); setAnswer(""); }}>
              Tekrar dene
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
