import { useState } from "react";
import { api } from "../api/endpoints";
import { videoErrorText } from "../lib/video";
import { OPTION_LETTERS, examSections, SECTION_RULES } from "../lib/exam";
import { scoreAnswer } from "../lib/exam-score";
import { RichInline } from "./RichText";

/** The whole exam solved on screen, then scored. Each answer is saved like a practice answer. */
export default function ExamSolve({ courseId, exam, points, onClose }) {
  const sections = examSections(exam.questions)
    .map((s) => ({ ...s, items: s.items.filter((q) => q.available !== false && q.kind !== "MATCHING") }))
    .filter((s) => s.items.length);
  const questions = sections.flatMap((s) => s.items);
  const [answers, setAnswers] = useState({}),
    [graded, setGraded] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const total = questions.reduce((n, q) => n + (points[q.id] || 0), 0);
  const earned = graded ? questions.reduce((n, q) => n + graded[q.id].earned, 0) : 0;
  const unanswered = questions.filter((q) => !answers[q.id]?.trim()).length;

  async function finish(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const next = {};
    try {
      for (const q of questions) {
        const answer = answers[q.id]?.trim();
        const result = answer ? await api.answerQuiz(courseId, q.id, answer) : null;
        next[q.id] = { result, ...scoreAnswer(result, answer, points[q.id] || 0) };
      }
      setGraded(next);
    } catch (err) {
      setError(videoErrorText(err));
    } finally {
      setBusy(false);
    }
  }
  function correct(id, value, max) {
    const earnedNow = Math.min(max, Math.max(0, Math.round(Number(value) || 0)));
    setGraded((g) => ({ ...g, [id]: { ...g[id], earned: earnedNow } }));
  }
  let number = 0;
  return (
    <form className="exam-solve product-form" onSubmit={finish} aria-label="Sınavı çöz">
      <header>
        <h2>{exam.title}</h2>
        <button type="button" className="product-link" onClick={onClose}>Kâğıda dön</button>
      </header>
      {graded && (
        <div className="exam-score" role="status">
          <strong>{earned} / {total} puan</strong>
          {questions.some((q) => graded[q.id].suggested) && (
            <p className="product-note">
              Yazılı cevapların puanı kaynak cümleleriyle kelime örtüşmesine göre önerildi, doğrulanmadı. Yanlış bulduğun puanı değiştirebilirsin.
            </p>
          )}
        </div>
      )}
      {sections.map((sec) => (
        <section key={sec.kind}>
          <h3>{SECTION_RULES[sec.kind]?.[0] || "Diğer sorular"}</h3>
          {sec.items.map((q) => {
            const mark = graded?.[q.id];
            const max = points[q.id] || 0;
            number += 1;
            return (
              <fieldset key={q.id} className="exam-solve-question">
                <legend>{number}. {q.question} <span className="exam-points">({max} puan)</span></legend>
                {q.options?.length ? (
                  q.options.map((option, i) => (
                    <label key={i} className="quiz-option">
                      <input type="radio" name={`solve-${q.id}`} disabled={Boolean(graded)} checked={answers[q.id] === String(i)} onChange={() => setAnswers((a) => ({ ...a, [q.id]: String(i) }))} />
                      <span>{OPTION_LETTERS[i]}) <RichInline text={option} /></span>
                    </label>
                  ))
                ) : (
                  <textarea aria-label={`${number}. sorunun yanıtı`} rows={q.kind === "OPEN" ? 4 : 2} maxLength={2000} disabled={Boolean(graded)} value={answers[q.id] || ""} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))} />
                )}
                {mark && (
                  <div className="exam-solve-mark">
                    {mark.suggested ? (
                      <label>
                        Önerilen puan
                        <input type="number" min={0} max={max} value={mark.earned} onChange={(e) => correct(q.id, e.target.value, max)} /> / {max}
                      </label>
                    ) : (
                      <strong>{!mark.result ? "Boş" : mark.earned === max ? "✓ Doğru" : "✗ Yanlış"} · {mark.earned} / {max}</strong>
                    )}
                    {mark.result?.expected && <p>Cevap anahtarı: {mark.result.expected}</p>}
                    {mark.result?.key_points?.length > 0 && (
                      <ul>{mark.result.key_points.map((p, i) => <li key={i}><RichInline text={p.text} /></li>)}</ul>
                    )}
                  </div>
                )}
              </fieldset>
            );
          })}
        </section>
      ))}
      {error && <p role="alert" className="product-error">{error}</p>}
      {!graded ? (
        <div className="product-actions">
          <button type="submit" className="exam-print" disabled={busy || unanswered === questions.length}>
            {busy ? "Puanlanıyor…" : "Sınavı bitir ve puanla"}
          </button>
          {unanswered > 0 && <span className="product-note">{unanswered} soru boş; boş sorular 0 puan.</span>}
        </div>
      ) : (
        <button type="button" className="exam-print" onClick={() => { setGraded(null); setAnswers({}); }}>Baştan çöz</button>
      )}
    </form>
  );
}
