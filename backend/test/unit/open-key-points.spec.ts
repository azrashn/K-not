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
    expect(openKeyPoints(source, quote, question)).toEqual([
      "Taşıma katmanı uçtan uca veri iletimini sağlar ve ağ katmanının hizmetlerini kullanır.",
      quote,
      "UDP taşıma katmanında veri iletimi için bağlantı kurmaz.",
    ]);
  });

  it("never lists more than the limit and keeps the quoted sentence", () => {
    const many = Array.from({ length: 9 }, (_, i) => `Taşıma katmanında veri iletimi örneği numara ${i}.`).join(" ");
    const points = openKeyPoints(`${many} ${quote}`, quote, question);
    expect(points).toHaveLength(KEY_POINTS_MAX);
    expect(points).toContain(quote);
  });

  it("falls back to the quote when it is not found, and to nothing without a quote", () => {
    expect(openKeyPoints("Başka bir metin parçası burada duruyor.", quote, question)).toEqual([quote]);
    expect(openKeyPoints(source, "", question)).toEqual([]);
  });
});
