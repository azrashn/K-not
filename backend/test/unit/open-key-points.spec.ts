import { KEY_POINTS_MAX, openKeyPoints } from "../../src/learning/open-key-points";

const source = [
  "Taşıma katmanı",
  "Taşıma katmanı uçtan uca veri iletimini sağlar ve ağ katmanının",
  "hizmetlerini kullanır. TCP taşıma katmanında güvenilir veri iletimi sağlar.",
  "- UDP taşıma katmanında veri iletimi için bağlantı kurmaz.",
  "Kitabın kapağı mavi renkli bir karton kullanılarak basılmıştır.",
].join("\n");
const quote = "TCP taşıma katmanında güvenilir veri iletimi sağlar.";
const question = "Taşıma katmanında veri iletimi nasıl sağlanır? Açıklayınız.";

describe("open key points", () => {
  it("lists the quoted and the related sentences in source order, wrapped lines joined", () => {
    expect(openKeyPoints(source, quote, question).map((p) => p.text)).toEqual([
      "Taşıma katmanı uçtan uca veri iletimini sağlar ve ağ katmanının hizmetlerini kullanır.",
      quote,
      "UDP taşıma katmanında veri iletimi için bağlantı kurmaz.",
    ]);
  });

  it("never lists more than the limit and keeps the quoted sentence", () => {
    const many = Array.from({ length: 9 }, (_, i) => `Taşıma katmanında veri iletimi örneği numara ${i}.`).join(" ");
    const points = openKeyPoints(`${many} ${quote}`, quote, question).map((p) => p.text);
    expect(points).toHaveLength(KEY_POINTS_MAX);
    expect(points).toContain(quote);
  });

  it("falls back to the quote when it is not found, and to nothing without a quote", () => {
    expect(openKeyPoints("Başka bir metin parçası burada duruyor.", quote, question)).toEqual([{ text: quote, main: true }]);
    expect(openKeyPoints(source, "", question)).toEqual([]);
  });

  it("adds neighbours of the same section, marked as such, when only one sentence is related", () => {
    const notes = [
      "## Katmanlar",
      "Her katman yalnızca alt katmanın hizmetini kullanır.",
      "Modelde toplam dört ayrı düzey bulunur.",
      "Alıcıda başlıklar ters sırayla tek tek çıkarılır.",
      "## Posta",
      "Posta sunucusundan iletiler başka bir yolla okunur.",
    ].join("\n");
    const main = "Her katman yalnızca alt katmanın hizmetini kullanır.";
    expect(openKeyPoints(notes, main, "Katmanlar nasıl çalışır?")).toEqual([
      { text: main, main: true },
      { text: "Modelde toplam dört ayrı düzey bulunur.", main: false },
      { text: "Alıcıda başlıklar ters sırayla tek tek çıkarılır.", main: false },
    ]);
  });
});
