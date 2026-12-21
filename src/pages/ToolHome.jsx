import { useEffect } from "react";
import { api } from "../api/endpoints";
import { useResource } from "../hooks/useApi";
import { useApp } from "../app/store";
import { PageFrame } from "../components/ui";
import { MobileBar } from "../components/PageBits";
import { PageTitle, EmptyState } from "../components/ProductUI";
import { visibleCode } from "../lib/course-code";

// Menüdeki Quiz, Sınav ve Kendin Anlat girişleri: bu araçlar derse bağlıdır. Tek ders varsa doğrudan
// onun sayfası açılır, birden fazlaysa önce ders seçilir.
// Her aracın kartında o araca ait sayılar görünür; tahmin ya da yüzde yok.
const statsOf = (c, tool) => {
  const sources = [c.material_count ?? c.documents?.total ?? 0, "kaynak"];
  if (tool === "alistirma") return [sources, [c.practice_count ?? 0, "alıştırma"]];
  if (tool === "sinav") return [sources, [c.exam_count ?? 0, "sınav"]];
  return [sources];
};

const TOOLS = {
  alistirma: {
    name: "Quiz",
    eyebrow: "Kaynakla çalış, geri bildirim al",
    title: "Quiz",
    intro: "Ders kaynaklarından alıştırma soruları hazırlanır; yanıtından sonra kaynağını görürsün.",
    empty: "Alıştırma yapmak için önce bir derse kayıtlı olmalısın.",
    tone: undefined,
    go: "Alıştırma yap",
  },
  sinav: {
    name: "Sınav",
    eyebrow: "Geçmiş sınavdan yeni sınav",
    title: "Sınavlar",
    intro: "Geçmiş bir sınavı yükle; sorularının biçimi öğrenilir ve ders kaynaklarından benzer yeni bir sınav hazırlanır.",
    empty: "Sınav hazırlamak için önce bir derse kayıtlı olmalısın.",
    tone: "red",
    go: "Sınav hazırla",
  },
  kontrol: {
    name: "Kendin Anlat",
    eyebrow: "Anlat, kaynakla karşılaştır",
    title: "Kendin Anlat",
    intro: "Konuyu kendi cümlelerinle yaz; hangi kısımların kaynakta bulunduğunu görürsün.",
    empty: "Kendin Anlat için önce bir derse kayıtlı olmalısın.",
    tone: undefined,
    go: "Anlatmaya başla",
  },
};

const EXAM_STEPS = [
  ["Geçmiş sınavı yükle", "Soruların biçimi ve dağılımı okunur."],
  ["Yeni sınav hazırla", "Sorular ders kaynaklarından çıkar."],
  ["Yazdır ya da çöz", "Kâğıt şablonu seç veya ekranda yanıtla."],
];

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
      {tool === "sinav" && (
        <ol className="exam-steps">
          {EXAM_STEPS.map(([title, text], i) => (
            <li key={title}>
              <span className="exam-step-no" aria-hidden>{i + 1}</span>
              <strong>{title}</strong>
              <span>{text}</span>
            </li>
          ))}
        </ol>
      )}
      {courses.error && (
        <div className="product-error" role="alert">
          Dersler yüklenemedi.{" "}
          <button className="product-link" onClick={courses.reload}>Yeniden dene</button>
        </div>
      )}
      {courses.loading && <p role="status" className="product-note">Dersler yükleniyor…</p>}
      {!courses.loading && !courses.error && !list.length && <EmptyState title="Henüz ders yok">{t.empty}</EmptyState>}
      {list.length > 1 && (
        <section aria-label={`${t.name} için ders seç`} className="exam-course-list tool-pick" data-tool={tool}>
          <h2 className="section-title">Hangi ders için?</h2>
          <ul>
            {list.map((c, i) => (
              <li key={c.id}>
                <button type="button" className="tool-pick-row" onClick={() => navigate(`/dersler/${c.id}/${tool}`)}>
                  <span className="tool-pick-no font-mono">{String(i + 1).padStart(2, "0")}</span>
                  <span className="tool-pick-main">
                    <strong className="tool-course-name">{c.name}</strong>
                    <span className="tool-pick-meta font-mono">
                      <span>{visibleCode(c.code) || c.category || "Ders"}</span>
                      {c.term && <span> · {c.term}</span>}
                    </span>
                  </span>
                  <span className="tool-pick-nums">
                    {statsOf(c, tool).map(([n, label]) => (
                      <span key={label}>
                        <b className="num">{n}</b> {label}
                      </span>
                    ))}
                  </span>
                  {tool === "sinav" && !statsOf(c, tool)[0][0] && <span className="tool-pick-need">Önce bu derse kaynak ekle.</span>}
                  <span className="tool-pick-go">{t.go} →</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageFrame>
  );
}
