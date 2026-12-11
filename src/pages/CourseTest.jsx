import { lazy, Suspense } from 'react'
import { useApp, TEST_SECTIONS } from '../app/store'
import { PageFrame } from '../components/ui'
import SelfCheck from '../components/SelfCheck'

// "Test et" sekmesi: kendini sınamak için üç bölüm tek yerde. Her bölüm eski sayfa bileşenidir.
const CourseQuiz = lazy(() => import('./CourseQuiz'))
const CourseExams = lazy(() => import('./CourseExams'))

export const TEST_LABEL = { alistirma: 'Alıştırma', sinav: 'Sınav', kontrol: 'Beni kontrol et' }
const TEST_HINT = {
  alistirma: 'Kaynaklarından sorular çöz.',
  sinav: 'Geçmiş sınavlardan ders sınavı hazırla.',
  kontrol: 'Konuyu kendi cümlelerinle yaz; her iddia materyallerinle karşılaştırılır, puan verilmez.',
}

function SelfCheckPage({ courseId }) {
  const { navigate } = useApp()
  return (
    <PageFrame>
      <h2 className="m-0 pt-4 text-[24px] font-semibold tracking-[-0.03em] text-ink">Beni kontrol et</h2>
      <p className="product-note">{TEST_HINT.kontrol}</p>
      <SelfCheck courseId={courseId} onOpenSource={(e) => navigate(`/dersler/${courseId}/calis`, { openSource: e })} />
    </PageFrame>
  )
}

function Section({ sub, courseId }) {
  switch (sub) {
    case 'sinav': return <CourseExams key={courseId} courseId={courseId} />
    case 'kontrol': return <SelfCheckPage courseId={courseId} />
    default: return <CourseQuiz courseId={courseId} />
  }
}

export default function CourseTest({ courseId, sub }) {
  const { navigate } = useApp()
  const active = TEST_SECTIONS.includes(sub) ? sub : TEST_SECTIONS[0]
  return (
    <div className="flex h-full min-h-0 flex-col">
      <nav aria-label="Test bölümleri" className="course-test-nav flex shrink-0 gap-1 px-5 pt-3 sm:px-10">
        <div className="mx-auto flex w-full max-w-[110rem] gap-1">
          {TEST_SECTIONS.map((id) => (
            <button
              key={id} type="button" aria-current={id === active ? 'page' : undefined}
              onClick={() => navigate(`/dersler/${courseId}/test/${id}`)}
              className={`press h-8 rounded-md px-3 text-[14px] font-medium ${id === active ? 'bg-accent text-white' : 'text-ink-2 hover:bg-ink/[0.06]'}`}
            >
              {TEST_LABEL[id]}
            </button>
          ))}
        </div>
      </nav>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<div role="status" aria-live="polite" className="p-6 text-sm text-ink-2">Yükleniyor…</div>}>
          <Section sub={active} courseId={courseId} />
        </Suspense>
      </div>
    </div>
  )
}
