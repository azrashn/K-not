import { useApp } from '../app/store'
import { PageFrame } from '../components/ui'
import SelfCheck from '../components/SelfCheck'

// "Beni kontrol et" sekmesi: kendi cümlelerin materyalle karşılaştırılır; puan verilmez.
export default function CourseSelfCheck({ courseId }) {
  const { navigate } = useApp()
  return (
    <PageFrame>
      <h2 className="m-0 pt-4 text-[24px] font-semibold tracking-[-0.03em] text-ink">Beni kontrol et</h2>
      <p className="product-note">Konuyu kendi cümlelerinle yaz. Her iddia ders materyallerinle karşılaştırılır; puan verilmez.</p>
      <SelfCheck courseId={courseId} onOpenSource={(e) => navigate(`/dersler/${courseId}/calis`, { openSource: e })} />
    </PageFrame>
  )
}
