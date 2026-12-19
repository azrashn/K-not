import { locationLabel } from "../lib/source-label";

// Ö2: "Neden bu kaynak?" Yalnızca aramanın kaydettiği sıra numaraları ve ortak kelimeler.
// Ham puan, yüzde ya da güven değeri gösterilmez. Hiçbir kaynakta why_found yoksa hiç çizilmez.
export default function WhyFound({ evidence }) {
  const list = Array.isArray(evidence) ? evidence : [];
  if (!list.some((e) => e?.why_found)) return null;
  return (
    <details className="why-found">
      <summary>Neden bu kaynak?</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">Kaynak</th>
            <th scope="col">Kelime sırası</th>
            <th scope="col">Anlam sırası</th>
            <th scope="col">Ortak kelimeler</th>
          </tr>
        </thead>
        <tbody>
          {list.map((e) => {
            const w = e.why_found;
            const name = `${e.title || "Kaynak"}${e.location ? ` · ${locationLabel(e.location)}` : ""}`;
            if (!w) {
              return (
                <tr key={e.id}>
                  <th scope="row">{name}</th>
                  <td colSpan={3}>Arama bulmadı; sen seçtin ya da açık sayfaydı.</td>
                </tr>
              );
            }
            return (
              <tr key={e.id}>
                <th scope="row">{name}</th>
                <td>{w.keyword_rank}. / {w.candidates}</td>
                <td>{w.semantic_rank == null ? "ölçülmedi" : `${w.semantic_rank}. / ${w.candidates}`}</td>
                <td>{w.shared_terms?.length ? w.shared_terms.join(", ") : "yok"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="product-note">Sıra, kaynağın aramada nasıl öne çıktığını gösterir; doğruluk ya da güven ölçüsü değildir.</p>
    </details>
  );
}
