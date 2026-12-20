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

// Her aracın kendi küçük sayfa görseli: soru ve şıklar / sınav kâğıdı / çizgili yazı.
function ToolSketch({ tool }) {
  if (tool === "alistirma")
    return (
      <div className="tool-sketch" data-tool="alistirma" aria-hidden="true">
        <span className="ts-no">Soru 1</span>
        <i className="ts-line" style={{ width: "82%" }} />
        <i className="ts-line" style={{ width: "56%" }} />
        <span className="ts-opts"><b /><b data-on="" /><b /><b /></span>
      </div>
    );
  if (tool === "sinav")
    return (
      <div className="tool-sketch" data-tool="sinav" aria-hidden="true">
        <span className="ts-no">Sınav kâğıdı</span>
        <span className="ts-q"><em>1.</em><i className="ts-line" style={{ width: "70%" }} /></span>
        <span className="ts-q"><em>2.</em><i className="ts-line" style={{ width: "58%" }} /></span>
        <span className="ts-q"><em>3.</em><i className="ts-line" style={{ width: "76%" }} /></span>
      </div>
    );
  return (
    <div className="tool-sketch" data-tool="kontrol" aria-hidden="true">
      <span className="ts-no">Kendi cümlelerin</span>
      <i className="ts-line" style={{ width: "92%" }} />
      <i className="ts-line" style={{ width: "74%" }} />
      <i className="ts-line" style={{ width: "40%" }} />
    </div>
  );
}

const TOOLS = {
  alistirma: {
    name: "Quiz",
    eyebrow: "Kaynakla çalış, geri bildirim al",
    title: "Quiz",
    intro: "Ders kaynaklarından alıştırma soruları hazırlanır; yanıtından sonra kaynağını görürsün.",
    empty: "Alıştırma yapmak için önce bir derse kayıtlı olmalısın.",
    tone: undefined,
    go: "Alıştırma yap",
    steps: ["Konuyu seç", "Soruları çöz", "Kaynağını gör"],
  },
  sinav: {
    name: "Sınav",
    eyebrow: "Geçmiş sınavdan yeni sınav",
    title: "Sınavlar",
    intro: "Geçmiş bir sınavı yükle; sorularının biçimi öğrenilir ve ders kaynaklarından benzer yeni bir sınav hazırlanır.",
    empty: "Sınav hazırlamak için önce bir derse kayıtlı olmalısın.",
    tone: "red",
    go: "Sınav hazırla",
    steps: ["Geçmiş sınavı yükle", "Soru biçimi öğrenilir", "Yeni sınav hazırlanır"],
  },
  kontrol: {
    name: "Kendin Anlat",
    eyebrow: "Anlat, kaynakla karşılaştır",
    title: "Kendin Anlat",
    intro: "Konuyu kendi cümlelerinle yaz; hangi kısımların kaynakta bulunduğunu görürsün.",
    empty: "Kendin Anlat için önce bir derse kayıtlı olmalısın.",
    tone: undefined,
    go: "Anlatmaya başla",
    steps: ["Konuyu kendin yaz", "Kaynakla karşılaştır", "Eksikleri gör"],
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
      <section className="tool-intro" data-tool={tool} aria-label={`${t.name} nasıl çalışır`}>
        <ToolSketch tool={tool} />
        <ol className="tool-steps">
          {t.steps.map((st, i) => (
            <li key={st}>
              <span className="font-mono">{i + 1}</span>
              {st}
            </li>
          ))}
        </ol>
      </section>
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
                <button type="button" className="tool-course" onClick={() => navigate(`/dersler/${c.id}/${tool}`)}>
                  <span className="tool-course-tab">{visibleCode(c.code) || c.category || "Ders"}</span>
                  <span className="tool-course-body">
                    <strong className="tool-course-name">{c.name}</strong>
                    {c.term && <span className="product-note">{c.term}</span>}
                    <dl className="course-nums">
                      {statsOf(c, tool).map(([n, label]) => (
                        <div key={label}>
                          <dd className="num">{n}</dd>
                          <dt>{label}</dt>
                        </div>
                      ))}
                    </dl>
                    <span className="tool-course-go">{t.go} →</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageFrame>
  );
}
