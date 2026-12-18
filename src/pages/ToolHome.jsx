import { useEffect } from "react";
import { api } from "../api/endpoints";
import { useResource } from "../hooks/useApi";
import { useApp } from "../app/store";
import { PageFrame } from "../components/ui";
import { MobileBar } from "../components/PageBits";
import { PageTitle, EmptyState } from "../components/ProductUI";

// Menüdeki Quiz, Sınav ve Kendin Anlat girişleri: bu araçlar derse bağlıdır. Tek ders varsa doğrudan
// onun sayfası açılır, birden fazlaysa önce ders seçilir.
const TOOLS = {
  alistirma: {
    name: "Quiz",
    eyebrow: "Kaynakla çalış, geri bildirim al",
    title: "Quiz",
    intro: "Ders kaynaklarından alıştırma soruları hazırlanır; yanıtından sonra kaynağını görürsün.",
    empty: "Alıştırma yapmak için önce bir derse kayıtlı olmalısın.",
    tone: undefined,
  },
  sinav: {
    name: "Sınav",
    eyebrow: "Geçmiş sınavdan yeni sınav",
    title: "Sınavlar",
    intro: "Geçmiş bir sınavı yükle; sorularının biçimi öğrenilir ve ders kaynaklarından benzer yeni bir sınav hazırlanır.",
    empty: "Sınav hazırlamak için önce bir derse kayıtlı olmalısın.",
    tone: "red",
  },
  kontrol: {
    name: "Kendin Anlat",
    eyebrow: "Anlat, kaynakla karşılaştır",
    title: "Kendin Anlat",
    intro: "Konuyu kendi cümlelerinle yaz; hangi kısımların kaynakta bulunduğunu görürsün.",
    empty: "Kendin Anlat için önce bir derse kayıtlı olmalısın.",
    tone: undefined,
  },
};

export default function ToolHome({ tool = "sinav" }) {
  const t = TOOLS[tool] || TOOLS.sinav;
  const { navigate } = useApp();
  const courses = useResource((signal) => api.courses(signal), []);
  const list = courses.data || [];
  const only = list.length === 1 ? list[0].id : null;
  useEffect(() => {
    if (only) navigate(`/dersler/${only}/${tool}`);
  }, [only, tool, navigate]);
  return (
    <PageFrame>
      <MobileBar title={t.name} />
      <PageTitle eyebrow={t.eyebrow} title={t.title} tone={t.tone}>
        {t.intro}
      </PageTitle>
      {courses.error && (
        <div className="product-error" role="alert">
          Dersler yüklenemedi.{" "}
          <button className="product-link" onClick={courses.reload}>Yeniden dene</button>
        </div>
      )}
      {courses.loading && <p role="status" className="product-note">Dersler yükleniyor…</p>}
      {!courses.loading && !courses.error && !list.length && <EmptyState title="Henüz ders yok">{t.empty}</EmptyState>}
      {list.length > 1 && (
        <section aria-label={`${t.name} için ders seç`} className="exam-course-list">
          <h2 className="section-title">Hangi ders için?</h2>
          <ul>
            {list.map((c) => (
              <li key={c.id}>
                <button type="button" className="exam-course" onClick={() => navigate(`/dersler/${c.id}/${tool}`)}>
                  {!/^P-[0-9a-f]{8}-/.test(c.code || "") && <span className="source-badge">{c.code}</span>}
                  <strong>{c.name}</strong>
                  <span className="product-note">{c.term}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageFrame>
  );
}
