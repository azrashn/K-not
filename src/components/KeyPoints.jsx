import { useState } from "react";
import { RichInline } from "./RichText";

const MARKS = ["Söyledim", "Eksik kaldı", "Emin değilim"];

/** Open answers: the student compares their answer with source sentences and marks each one. The marks are
 *  the student's own note; nothing is counted, judged or stored. Give a new key for a new answer. */
export default function KeyPoints({ points }) {
  const [marks, setMarks] = useState({});
  return (
    <div className="key-points">
      <p><strong>Cevabını kaynakla karşılaştır</strong></p>
      <p className="product-note">Her cümle için kendin işaretle. İşaretlerin puanlanmaz ve kaydedilmez. “Aynı bölümden” yazan cümleler cevabın parçası olmayabilir.</p>
      <ol>
        {points.map((point, i) => (
          <li key={i}>
            <span className="source-badge">{point.main ? "Sorunun dayandığı cümle" : "Aynı bölümden"}</span>
            <blockquote><RichInline text={point.text} /></blockquote>
            <div role="group" aria-label={`${i + 1}. cümle için işaretin`}>
              {MARKS.map((mark) => (
                <button
                  key={mark}
                  type="button"
                  aria-pressed={marks[i] === mark}
                  onClick={() => setMarks((m) => ({ ...m, [i]: m[i] === mark ? undefined : mark }))}
                >
                  {mark}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
