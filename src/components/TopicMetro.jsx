import { Check, X } from '@phosphor-icons/react'

// Konular: yalnızca gerçek alıştırma verisinden çizilir (grup = materyal, satır = alıştırma yapılan konu).
// Durum son denemenin sonucudur; öncül/ardıl ilişkisi ya da hâkimiyet puanı uydurulmaz.
const STATE = {
  ok: { label: 'Eşleşti', Icon: Check },
  review: { label: 'Tekrar incele', Icon: X },
  pending: { label: 'Değerlendirme bekliyor', Icon: null },
}
const stateOf = (score) => (score === 1 ? 'ok' : score === 0 ? 'review' : 'pending')

export const NO_TOPIC = 'Konu çıkarılmadı'

// Materyal adı ("Chapter_4", "Chapter_4 (1).pdf") konu değildir: konu alanına materyal adı yazılmış ya da
// konu boş kalmışsa deneme "Konu çıkarılmadı" altında gösterilir; ad konu gibi sunulmaz.
const plainName = (t) => String(t || '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/\s*\(\d+\)\s*$/, '').toLowerCase().replace(/[\s_-]+/g, ' ').trim()

export function topicOf(attempt) {
  const topic = String(attempt?.topic || '').trim()
  if (!topic) return NO_TOPIC
  const name = plainName(attempt?.source?.title)
  return name && plainName(topic) === name ? NO_TOPIC : topic
}

export function buildLines(attempts, courseNames = {}) {
  const lines = new Map()
  const ordered = [...attempts].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  for (const a of ordered) {
    const title = a.source?.title || courseNames[a.course_id] || 'Kaynak'
    const key = `${a.course_id}::${title}`
    if (!lines.has(key)) lines.set(key, { key, title, courseId: a.course_id, stops: new Map() })
    const line = lines.get(key)
    const topic = topicOf(a)
    const stop = line.stops.get(topic) || { topic, tries: 0 }
    line.stops.set(topic, { ...stop, tries: stop.tries + 1, last: a })
  }
  return [...lines.values()].map((l) => ({ ...l, stops: [...l.stops.values()] }))
}

export default function TopicMetro({ attempts, courseNames, onOpen }) {
  const lines = buildLines(attempts, courseNames)
  if (!lines.length) return null
  return (
    <section aria-label="Konu haritası" className="topics">
      <div className="section-heading">
        <h2>Konular</h2>
        <span>Alıştırma yaptığın konular · gerçek denemelerden</span>
      </div>
      {lines.map((line) => (
        <div key={line.key} className="topic-group">
          <h3>{line.title}</h3>
          <ul>
            {line.stops.map((s) => {
              const state = stateOf(s.last.score)
              const st = STATE[state]
              const Icon = st.Icon
              return (
                <li key={s.topic}>
                  <button type="button" className="topic-row" data-state={state} onClick={() => onOpen(s.last)} title={`${s.topic} · ${st.label}`}>
                    <span className="topic-state">{Icon ? <Icon size={12} weight="bold" aria-hidden /> : <span className="topic-dot" aria-hidden />}{st.label}</span>
                    <span className="topic-name">{s.topic}</span>
                    <span className="topic-tries">{s.tries > 1 ? `${s.tries} deneme` : '1 deneme'}</span>
                    <span aria-hidden className="topic-go">→</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      <p className="product-note">Durum, o konudaki son denemenin sonucunu gösterir; hâkimiyet tahmini değildir.</p>
    </section>
  )
}
