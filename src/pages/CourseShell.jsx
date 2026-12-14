import { lazy, Suspense, useEffect, useState } from 'react'
import { api } from '../api/endpoints'
import { useApp, COURSE_TABS } from '../app/store'
import { ShellContext } from '../app/shell-context'
import { useResource } from '../hooks/useApi'
import { MobileBar } from '../components/PageBits'
import { CourseEditor, CourseRemoval } from '../components/ProductUI'
import { PageFrame } from '../components/ui'
import CoverageMap from '../components/CoverageMap'
import { LoadState } from './Courses'
import { visibleCode } from '../lib/course-code'
import AnswerMoreMenu from './workspace/AnswerMoreMenu'

// Sekmelerin içeriği olduğu gibi mevcut sayfa bileşenleridir; kabuk yalnız üst şeridi ekler.
const LearningWorkspace = lazy(() => import('./LearningWorkspace'))
const CourseDetail = lazy(() => import('./CourseDetail'))
const CourseQuiz = lazy(() => import('./CourseQuiz'))
const CourseExams = lazy(() => import('./CourseExams'))
const CourseSelfCheck = lazy(() => import('./CourseSelfCheck'))

const PRIMARY_TABS = ['calis', 'alistirma', 'sinav']
const MORE_TABS = ['materyaller', 'kontrol', 'ilerleme']
export const TAB_LABEL = { calis: 'Çalış', materyaller: 'Materyaller', alistirma: 'Alıştırma', sinav: 'Sınav', kontrol: 'Beni kontrol et', ilerleme: 'İlerleme' }

function Progress({ courseId }) {
  const { navigate } = useApp()
  return (
    <PageFrame>
      <h2 className="m-0 pt-4 text-[24px] font-semibold tracking-[-0.03em] text-ink">İlerleme</h2>
      <CoverageMap courseId={courseId} onOpenPage={(m, page) => navigate(`/dersler/${courseId}/calis`, { openPage: { materialId: m.material_id, page } })} />
    </PageFrame>
  )
}

function TabContent({ tab, courseId }) {
  switch (tab) {
    case 'materyaller': return <CourseDetail courseId={courseId} />
    case 'alistirma': return <CourseQuiz courseId={courseId} />
    case 'sinav': return <CourseExams key={courseId} courseId={courseId} />
    case 'kontrol': return <CourseSelfCheck courseId={courseId} />
    case 'ilerleme': return <Progress courseId={courseId} />
    default: return <LearningWorkspace key={courseId} courseId={courseId} />
  }
}

// ⋮ menüsü: ders kartındaki Düzenle / Sil / Arşivle eylemleriyle aynı işlevler.
function CourseActions({ course, reload }) {
  const { navigate } = useApp()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [archived, setArchived] = useState(null)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!open) return
    const ctl = new AbortController()
    api.courses(ctl.signal, true).then(
      (list) => { if (!ctl.signal.aborted) setArchived(Boolean(list.find((x) => x.id === course.id)?.archived)) },
      () => {},
    )
    return () => ctl.abort()
  }, [open, course.id])
  const toggleArchive = async () => {
    try {
      await api.archiveCourse(course.id, !archived)
      setNotice(archived ? 'Ders arşivden çıkarıldı.' : 'Ders yalnız senin listende arşivlendi. Materyallere dokunulmadı.')
      setArchived(!archived)
    } catch {
      setNotice('İşlem tamamlanamadı.')
    }
  }
  return (
    <>
      <details className="viewer-more course-shell-more" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary aria-label="Ders eylemleri" title="Ders eylemleri">⋮</summary>
        <div className="viewer-actions">
          {course.can_manage && <button type="button" className="product-link" onClick={() => { setOpen(false); setEditing(true) }}>Düzenle</button>}
          {course.can_manage && (
            <button type="button" className="product-link" onClick={() => { setOpen(false); setRemoving(true) }}>
              {course.lifecycle === 'DELETING' ? 'Silmeyi sürdür' : 'Sil'}
            </button>
          )}
          <button type="button" className="product-link" disabled={archived === null} onClick={() => { setOpen(false); void toggleArchive() }}>
            {archived ? 'Arşivden çıkar' : 'Arşivle'}
          </button>
        </div>
      </details>
      {notice && <p role="status" className="m-0 text-[14px] text-ink-3">{notice}</p>}
      {editing && <CourseEditor course={course} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload() }} />}
      {removing && <CourseRemoval course={course} onClose={() => setRemoving(false)} onRemoved={() => { setRemoving(false); navigate('/dersler') }} />}
    </>
  )
}

export default function CourseShell({ courseId, tab }) {
  const { navigate } = useApp()
  const course = useResource((signal) => api.course(courseId, signal), [courseId])
  const c = course.data
  const active = COURSE_TABS.includes(tab) ? tab : 'calis'
  useEffect(() => {
    document.title = `${TAB_LABEL[active]}${c ? ` · ${c.name}` : ''} — K-not`
  }, [active, c])

  const label = (id) => (id === 'materyaller' && c ? `Materyaller ${c.material_count ?? 0}` : TAB_LABEL[id])
  return (
    <div className="flex h-full min-w-0 flex-col pb-14 sm:pb-0" data-course-shell>
      <MobileBar />
      <ShellContext.Provider value>
        <header className="course-shell-top shrink-0 px-5 pt-3 sm:px-10 lg:pt-8">
          <div className="mx-auto w-full max-w-[110rem]">
            <button type="button" onClick={() => navigate('/dersler')} className="press -ml-2 rounded-md px-2 py-1 text-[14px] text-ink-3 hover:bg-ink/[0.05] hover:text-ink">← Dersler</button>
            <div className="mt-1 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h1 className="m-0 truncate text-[24px] font-semibold leading-tight tracking-[-0.03em] text-ink">
                  {c?.name || (course.error ? 'Ders' : 'Ders yükleniyor…')}
                </h1>
                {c && <p className="m-0 mt-1 hidden truncate text-[14px] text-ink-3 sm:block">{[visibleCode(c.code), c.instructor_name, c.term].filter(Boolean).join(' · ')}</p>}
              </div>
              {c && <CourseActions course={c} reload={course.reload} />}
            </div>
            <nav aria-label="Ders bölümleri" className="course-shell-tabs mt-3 hidden gap-1 sm:flex overflow-x-auto border-b border-hair pb-2">
              {COURSE_TABS.map((id) => (
                <button
                  key={id} type="button" aria-current={id === active ? 'page' : undefined}
                  onClick={() => navigate(`/dersler/${courseId}/${id}`)}
                  className={`press h-9 shrink-0 rounded-lg px-3 text-[14px] font-medium ${id === active ? 'bg-ink text-white' : 'text-ink-2 hover:bg-ink/[0.06]'}`}
                >
                  {label(id)}
                </button>
              ))}
            </nav>
          </div>
        </header>
        {course.error ? (
          <div className="px-5 pt-6 sm:px-10">
            {course.error.code === 'NOT_FOUND'
              ? <p className="m-0 text-ink-2">Ders bulunamadı ya da bu derse kayıtlı değilsin.</p>
              : <LoadState error={course.error} onRetry={course.reload} />}
          </div>
        ) : (
          <div className="min-h-0 flex-1">
            <Suspense fallback={<div role="status" aria-live="polite" className="p-6 text-sm text-ink-2">Yükleniyor…</div>}>
              <TabContent tab={active} courseId={courseId} />
            </Suspense>
          </div>
        )}
        <nav aria-label="Ders bölümleri (alt gezinme)" className="course-bottom-nav sm:hidden">
          {PRIMARY_TABS.map((id) => (
            <button key={id} type="button" aria-current={id === active ? 'page' : undefined} onClick={() => navigate(`/dersler/${courseId}/${id}`)}>
              {TAB_LABEL[id]}
            </button>
          ))}
          <AnswerMoreMenu
            label="Diğer" ariaLabel="Diğer ders bölümleri"
            items={MORE_TABS.map((id) => ({ label: label(id), onSelect: () => navigate(`/dersler/${courseId}/${id}`) }))}
          />
        </nav>
      </ShellContext.Provider>
    </div>
  )
}
