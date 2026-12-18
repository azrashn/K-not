import AnswerMoreMenu from './workspace/AnswerMoreMenu'
import { api } from '../api/endpoints'
import { errorText } from '../api/messages'
import { useApp } from '../app/store'
import { useResource } from '../hooks/useApi'
import { PageFrame, Btn } from '../components/ui'
import { MobileBar } from '../components/PageBits'
import { useState } from 'react'
import { examDateLabel, splitUpcoming } from '../lib/exam-date'
import { visibleCode } from '../lib/course-code'
import {
  CourseEditor,
  CourseRemoval,
  EmptyState,
  PageTitle,
} from '../components/ProductUI'

/** Ders kartındaki hazırlık özeti, sunucunun belge sayılarından. */
export function courseReadiness(d) {
  if (!d || d.total === 0) return { tone: 'busy', text: 'Henüz materyal yok' }
  if (d.processing > 0)
    return { tone: 'busy', text: `${d.processing} materyal hazırlanıyor` }
  if (d.failed > 0)
    return { tone: 'error', text: `${d.failed} materyalde sorun var` }
  return { tone: 'ready', text: 'Tüm materyaller hazır' }
}

export function LoadState({ loading, error, onRetry, empty, emptyText }) {
  if (loading) {
    return (
      <p
        className="load-line m-0 flex items-center gap-3 py-8 text-[16px] text-ink-3"
        role="status"
      >
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="breathe size-1.5 rounded-full bg-accent"
              style={{ animationDelay: `${i * 160}ms` }}
            />
          ))}
        </span>
        Yükleniyor…
      </p>
    )
  }
  if (error) {
    return (
      <div role="alert" className="py-8">
        <p className="m-0 text-[16px] text-kopuk">{errorText(error)}</p>
        {onRetry && error.code !== 'NOT_FOUND' && (
          <Btn variant="soft" size="sm" className="mt-3" onClick={onRetry}>
            Tekrar dene
          </Btn>
        )}
      </div>
    )
  }
  if (empty)
    return <p className="m-0 py-8 text-[16px] text-ink-2">{emptyText}</p>
  return null
}


const dayLabel = (iso) => new Date(iso).toLocaleDateString('tr-TR')

function Nums({ c, tone }) {
  const items = [
    [c.material_count ?? c.documents?.total ?? 0, 'kaynak'],
    [c.practice_count ?? 0, 'alıştırma'],
    [c.exam_count ?? 0, 'sınav'],
  ]
  return (
    <dl className={`course-nums${tone ? ` is-${tone}` : ''}`}>
      {items.map(([n, label]) => (
        <div key={label}>
          <dd className="num">{n}</dd>
          <dt>{label}</dt>
        </div>
      ))}
    </dl>
  )
}

function lastStudied(c) {
  return c.last_studied_at ? `Son çalışma ${dayLabel(c.last_studied_at)}` : 'Henüz çalışma kaydı yok'
}

export default function Courses() {
  const { navigate } = useApp()
  const [archived, setArchived] = useState(false),
    [search, setSearch] = useState(''),
    [sort, setSort] = useState('recent'),
    [editing, setEditing] = useState(null),
    [removing, setRemoving] = useState(null),
    [notice, setNotice] = useState('')
  const {
    data: courses,
    error,
    loading,
    reload,
  } = useResource((signal) => api.courses(signal, archived), [archived])
  const matching = [...(courses || [])]
    .filter((c) =>
      `${c.name} ${c.category || ''}`
        .toLocaleLowerCase('tr')
        .includes(search.toLocaleLowerCase('tr')),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'tr')
        : new Date(b.last_studied_at || 0) - new Date(a.last_studied_at || 0),
    )
  // Sınavı yaklaşan ders yalnız aktif listede üste çıkar.
  const { upcoming, others } = archived ? { upcoming: [], others: matching } : splitUpcoming(matching)
  const today = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })

  const menu = (c) => (
    <div className="course-card-menu">
      <AnswerMoreMenu
        iconOnly down
        ariaLabel={`${c.name} için eylemler`}
        items={[
          ...(c.can_manage ? [
            { label: 'Düzenle', onSelect: () => setEditing(c) },
            { label: c.lifecycle === 'DELETING' ? 'Silmeyi sürdür' : 'Sil', onSelect: () => setRemoving(c) },
          ] : []),
          {
            label: c.archived ? 'Arşivden çıkar' : 'Arşivle',
            onSelect: async () => {
              try {
                await api.archiveCourse(c.id, !c.archived)
                setNotice(c.archived ? 'Ders arşivden çıkarıldı.' : 'Ders yalnız senin listende arşivlendi. Materyallere dokunulmadı.')
                reload()
              } catch {
                setNotice('İşlem tamamlanamadı.')
              }
            },
          },
        ]}
      />
    </div>
  )

  return (
    <PageFrame>
      <MobileBar />
      <PageTitle
        eyebrow={`Çalışma masası · ${today}`}
        title="Dersler"
        tone="blue"
        actions={<Btn onClick={() => setEditing({})}>+ Yeni ders oluştur</Btn>}
      >
        {!archived && courses
          ? `${courses.length} aktif ders${upcoming.length ? ` · ${upcoming.length} sınav yaklaşıyor` : ''}`
          : 'Arşivdeki dersler yalnız senin listende saklanır.'}
      </PageTitle>

      <div className="course-tabs" role="group" aria-label="Ders listesi">
        <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)}>Aktif</button>
        <button type="button" aria-pressed={archived} onClick={() => setArchived(true)}>Arşiv</button>
      </div>
      <div className="product-toolbar">
        <input
          aria-label="Derslerde ara"
          placeholder="Ders adı veya alan ara…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Dersleri sırala"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="recent">Son çalışılan</option>
          <option value="name">Ada göre</option>
        </select>
      </div>
      {notice && (
        <p role="status" className="product-note">
          {notice}
        </p>
      )}

      <LoadState
        loading={loading}
        error={error}
        onRetry={reload}
        empty={courses?.length === 0}
        emptyText={archived ? 'Arşivde ders yok.' : 'Henüz bir dersin yok. İlk dersini oluşturup materyal ekleyebilirsin.'}
      />

      {upcoming.length > 0 && (
        <section aria-label="Sınavı yaklaşan dersler" className="course-upcoming">
          <h2 className="course-section-label">Sınavı yaklaşan</h2>
          {upcoming.map((c) => (
            <article key={c.id} className="course-feature">
              {menu(c)}
              <div className="course-feature-main">
                <span className="course-feature-date">Sınav: {examDateLabel(c.exam_date)}</span>
                {visibleCode(c.code) && <span className="course-feature-code">{visibleCode(c.code)}</span>}
                <h3 title={c.name}>{c.name}</h3>
                <p>{lastStudied(c)}</p>
              </div>
              <Nums c={c} tone="feature" />
              <div className="course-feature-actions">
                <button type="button" className="course-feature-primary" disabled={c.lifecycle === 'DELETING'} onClick={() => navigate(`/dersler/${c.id}/calis`)}>
                  Çalışmaya devam et
                </button>
                <button type="button" className="course-feature-secondary" onClick={() => navigate(`/dersler/${c.id}/sinav`)}>
                  Sınav hazırla
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {others.length > 0 && (
        <ul className="courses-grid">
          {others.map((c) => {
            const count = c.material_count ?? c.documents?.total ?? 0
            const tab = visibleCode(c.code) || c.category || 'Ders'
            return (
              <li key={c.id} className="course-folder">
                <span className="course-folder-tab">{tab}</span>
                <div className="course-folder-body">
                  {menu(c)}
                  <button
                    type="button"
                    disabled={c.lifecycle === 'DELETING'}
                    onClick={() => navigate(`/dersler/${c.id}/calis`)}
                    className="course-folder-main"
                  >
                    <span className="course-name block" title={c.name}>{c.name}</span>
                    <span className="course-folder-meta">
                      {c.lifecycle === 'DELETING' ? 'Silme işlemi bekliyor' : c.archived ? `Arşivde · ${lastStudied(c)}` : count === 0 ? 'Yeni ders' : lastStudied(c)}
                    </span>
                    {count > 0 && <Nums c={c} />}
                  </button>
                  {count === 0 ? (
                    <div className="course-empty-box">
                      <span>Başlamak için bir materyal ekle: PDF, slayt, video ya da not.</span>
                      <Btn variant="soft" size="sm" onClick={() => navigate(`/dersler/${c.id}/materyaller`)}>+ Materyal ekle</Btn>
                    </div>
                  ) : (
                    <div className="course-folder-foot">
                      <button type="button" className="product-link" onClick={() => navigate(`/dersler/${c.id}/calis`)}>Çalışmaya devam et →</button>
                      <button type="button" className="product-link" onClick={() => navigate(`/dersler/${c.id}/alistirma`)}>Alıştırma yap</button>
                    </div>
                  )}
                  {c.deletion_error && <p className="product-error mt-3">{c.deletion_error}</p>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {!loading && courses?.length > 0 && !matching.length && (
        <EmptyState title="Eşleşen ders yok">
          Aramanı değiştirebilir veya arşivdeki dersleri gösterebilirsin.
        </EmptyState>
      )}
      {editing && (
        <CourseEditor
          course={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={(c) => {
            setEditing(null)
            reload()
            if (!editing.id) navigate(`/dersler/${c.id}/calis`)
          }}
        />
      )}
      {removing && (
        <CourseRemoval
          course={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null)
            reload()
            setNotice('Ders ve kendi öğrenme verilerin silindi.')
          }}
        />
      )}
    </PageFrame>
  )
}
