import { useState } from 'react'
import { api } from '../api/endpoints'
import { useResource } from '../hooks/useApi'
import { useApp } from '../app/store'
import { PageFrame, Btn } from '../components/ui'
import { MobileBar } from '../components/PageBits'
import { PageTitle, Metric, EmptyState } from '../components/ProductUI'
import { LoadState } from './Courses'
import TopicMetro, { topicOf } from '../components/TopicMetro'
import ExamResults, { examsOf } from '../components/ExamResults'
const watched = (intervals) =>
  (Array.isArray(intervals) ? intervals : []).reduce(
    (n, i) => n + Math.max(0, i.end_ms - i.start_ms),
    0,
  )
function groupByDay(attempts) {
  const map = new Map();
  for (const a of attempts) {
    const day = new Date(a.created_at).toLocaleDateString('tr-TR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    if (!map.has(day)) map.set(day, []);
    map.get(day).push(a);
  }
  return [...map.entries()];
}

export default function LearningAnalytics() {
  const { navigate } = useApp(),
    resource = useResource((signal) => api.learningOverview(signal), []),
    data = resource.data,
    [tab, setTab] = useState('alistirmalar'),
    exams = useResource(async (signal) => {
      const courses = await api.courses(signal)
      const lists = await Promise.all(
        courses.map(async (c) => (await api.exams(c.id, signal).catch(() => [])).map((e) => ({ ...e, course: c }))),
      )
      return examsOf(lists)
    }, [])
  return (
    <PageFrame>
      <MobileBar />
      <PageTitle
        title="Sonuçlarım"
        actions={<Btn onClick={() => navigate('/quiz')}>Yeni alıştırma</Btn>}
      >
        Kayıtlı alıştırma yanıtların ve çalışma kayıtların. Bir materyali açmak
        ya da videoyu izlemek, konuyu öğrendiğini kanıtlamaz.
      </PageTitle>
      <div className="course-tabs" role="group" aria-label="Sonuç türü">
        <button type="button" aria-pressed={tab === 'alistirmalar'} onClick={() => setTab('alistirmalar')}>
          Alıştırmalar{data ? ` · ${data.attempts.length}` : ''}
        </button>
        <button type="button" aria-pressed={tab === 'sinavlar'} onClick={() => setTab('sinavlar')}>
          Sınavlar{exams.data ? ` · ${exams.data.length}` : ''}
        </button>
      </div>
      {tab === 'sinavlar' && (
        <>
          <LoadState loading={exams.loading} error={exams.error} onRetry={exams.reload} />
          {exams.data && <ExamResults exams={exams.data} />}
        </>
      )}
      {tab === 'alistirmalar' && (
        <LoadState
          loading={resource.loading}
          error={resource.error}
          onRetry={resource.reload}
        />
      )}
      {tab === 'alistirmalar' && data && (
        <>
          <section className="metric-strip results-stats">
            <Metric
              label="Çalışma kaydı olan ders"
              value={data.activities.length}
            />
            <Metric label="Yanıtlanan alıştırma" value={data.attempts.length} />
            <Metric
              label="Cevap anahtarıyla eşleşen"
              value={data.correct_count}
              detail={`${data.graded_count} otomatik değerlendirilen yanıt içinde`}
            />
            <Metric
              label="Gözlenen video süresi"
              value={`${Math.round(data.video_progress.reduce((n, v) => n + watched(v.intervals), 0) / 60000)} dk`}
              detail="Aralıkların birleşimi"
            />
          </section>
          <TopicMetro
            attempts={data.attempts}
            courseNames={Object.fromEntries(data.activities.map((a) => [a.courseId, a.course.name]))}
            onOpen={(a) => navigate(`/dersler/${a.course_id}/alistirma`, { quizId: a.quiz_id })}
          />
          <div className="dashboard-grid">
            <section>
              <div className="section-heading">
                <h2>Alıştırma geçmişi</h2>
                <span>Gerçek yanıtlar</span>
              </div>
              {!data.attempts.length ? (
                <EmptyState title="Henüz alıştırma sonucu yok">
                  Kaynaklarınla bir alıştırma çöz. Sonuç ve tekrar bağlantısı
                  burada görünür.
                </EmptyState>
              ) : (
                <div className="attempt-days">
                  {groupByDay(data.attempts).map(([day, items]) => (
                    <section key={day} className="attempt-day">
                      <h3>{day}</h3>
                      <ul>
                        {items.map((a) => (
                          <li
                            key={a.id}
                            data-state={
                              a.score === 1 ? 'ok' : a.score === 0 ? 'review' : 'wait'
                            }
                          >
                            <span className="attempt-state">
                              {a.score === 1
                                ? '✓ Eşleşti'
                                : a.score === 0
                                  ? '↻ Tekrar incele'
                                  : '… Değerlendirme bekliyor'}
                            </span>
                            <strong>{topicOf(a)}</strong>
                            <time>
                              {new Date(a.created_at).toLocaleTimeString('tr-TR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </time>
                            <span className="attempt-actions">
                              <button
                                className="product-link"
                                onClick={() =>
                                  navigate(`/dersler/${a.course_id}/alistirma`, {
                                    quizId: a.quiz_id,
                                  })
                                }
                              >
                                Alıştırmayı aç →
                              </button>
                              {a.source && (
                                <button
                                  className="product-link"
                                  onClick={() =>
                                    navigate(`/dersler/${a.course_id}/calis`, {
                                      openSource: a.source,
                                    })
                                  }
                                >
                                  Kaynağa dön →
                                </button>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </section>
            <aside>
              <div className="section-heading">
                <h2>Çalışmaya dön</h2>
              </div>
              {data.activities.map((a, i) => (
                <button
                  key={a.courseId}
                  data-hue={i % 5}
                  className="resume-row result-course"
                  onClick={() =>
                    navigate(`/dersler/${a.courseId}/calis`, { resume: a })
                  }
                >
                  <strong>{a.course.name}</strong>
                  <span>{a.topic || 'Materyalleri incele'}</span>
                  <small>
                    {new Date(a.updatedAt).toLocaleString('tr-TR')} →
                  </small>
                </button>
              ))}
              <p className="product-note mt-5">
                Konu hâkimiyetini tahmin etmek için yeterli bağımsız
                değerlendirme verisi bulunmuyor. Açık uçlu yanıtlar otomatik
                doğru/yanlış puanına katılmaz.
              </p>
              <div className="section-heading mt-6">
                <h2>Video etkinliği</h2>
              </div>
              {data.video_progress.map((v) => (
                <button
                  key={v.video_id}
                  className="resume-row"
                  onClick={() =>
                    navigate(`/dersler/${v.course_id}/calis`, {
                      resume: { materialId: 'video_' + v.video_id },
                    })
                  }
                >
                  <strong>{v.title}</strong>
                  <span>
                    {Math.round(watched(v.intervals) / 1000)} saniye izleme
                    gözlemi
                  </span>
                </button>
              ))}
            </aside>
          </div>
        </>
      )}
    </PageFrame>
  )
}
