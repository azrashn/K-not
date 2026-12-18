import { useState } from 'react'
import { api } from '../api/endpoints'
import { useApp } from '../app/store'
import { EmptyState } from './ProductUI'

// Sonuçlarım › Sınavlar: hazırlanan sınavlar ve cevap anahtarı. Sınavlarda puan tutulmaz,
// verilen cevaplar kaydedilmez; burada yalnız hazırlanan sınavın kendisi vardır.
export function examsOf(lists) {
  return lists
    .flat()
    .filter((e) => e.status === 'READY' || e.status === 'PARTIAL')
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

function AnswerKey({ courseId, examId }) {
  const [state, setState] = useState({ phase: 'idle' })
  const load = async () => {
    if (state.phase !== 'idle') return
    setState({ phase: 'loading' })
    try {
      const [exam, key] = await Promise.all([api.exam(courseId, examId), api.examKey(courseId, examId)])
      const byId = new Map((key.key || []).map((k) => [k.quiz_id, k]))
      setState({ phase: 'ready', rows: (exam.questions || []).map((q) => ({ q, k: byId.get(q.id) })) })
    } catch {
      setState({ phase: 'error' })
    }
  }
  return (
    <details className="exam-result-key" onToggle={(e) => e.currentTarget.open && void load()}>
      <summary>Cevap anahtarı</summary>
      {state.phase === 'loading' && <p role="status" className="product-note">Yükleniyor…</p>}
      {state.phase === 'error' && <p role="alert" className="product-error">Cevap anahtarı yüklenemedi.</p>}
      {state.phase === 'ready' && (
        <ol>
          {state.rows.map(({ q, k }, i) => (
            <li key={q.id ?? i}>
              {q.available === false || k?.available === false ? (
                <span className="product-note">Kaynak kaldırıldı ya da değişti; soru gösterilmiyor.</span>
              ) : (
                <>
                  <span className="exam-result-q">{q.question}</span>
                  <span>{k?.expected ?? 'Açık uçlu: öğretmen değerlendirir'}{k?.explanation ? ` — ${k.explanation}` : ''}</span>
                  {k?.source?.title && <small>{k.source.title}</small>}
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </details>
  )
}

export default function ExamResults({ exams }) {
  const { navigate } = useApp()
  return (
    <section aria-label="Hazırlanan sınavlar" className="exam-results">
      <p className="product-note">
        Sınavlarda puan tutulmaz; verdiğin cevaplar kaydedilmez. Burada hazırladığın sınavlar ve cevap anahtarları durur.
      </p>
      {!exams.length ? (
        <EmptyState title="Henüz hazırlanmış sınav yok">
          Bir dersin Sınav sekmesinde geçmiş sınavdan yeni sınav hazırlayabilirsin.
        </EmptyState>
      ) : (
        exams.map((e) => (
          <article key={e.id} className="exam-result">
            <div className="exam-result-head">
              <div>
                <p className="exam-result-meta">{e.course.name} · hazırlandı {new Date(e.created_at).toLocaleDateString('tr-TR')}</p>
                <h3>{e.title}</h3>
                <p className="exam-result-meta">
                  {e.produced} soru{e.produced < e.requested ? ` (${e.requested} istendi)` : ''}
                </p>
              </div>
              <button type="button" className="exam-result-open" onClick={() => navigate(`/dersler/${e.course.id}/sinav`)}>
                Sınavı aç
              </button>
            </div>
            <AnswerKey courseId={e.course.id} examId={e.id} />
          </article>
        ))
      )}
    </section>
  )
}
