import { outsideTopic } from "../../../src/learning/generation/topic-mention";

const source = [
  "Taşıma katmanı",
  "Taşıma katmanı süreçler arasında veri iletimini sağlar.",
  "TCP güvenilir bir protokoldür.",
  ...Array.from({ length: 4 }, (_, i) => `Akış denetimi ile ilgili ${i}. açıklama cümlesi.`),
  "İnternet katmanı",
  "IPv4 adresi 32 bit uzunluğundadır.",
].join("\n");

describe("outside the topic", () => {
  it("says so for a sentence of another section, even one that shares a word of the topic", () => {
    expect(outsideTopic("taşıma katmanı", source, "IPv4 adresi 32 bit uzunluğundadır.")).toBe(true);
  });
  it("stays quiet near a mention of the whole topic", () => {
    expect(outsideTopic("taşıma katmanı", source, "TCP güvenilir bir protokoldür.")).toBe(false);
  });
  it("takes one of two listed subjects", () => {
    expect(outsideTopic("TCP ve UDP", source, "TCP güvenilir bir protokoldür.")).toBe(false);
  });
  it("says nothing without a topic or when the quote is not found", () => {
    expect(outsideTopic("", source, "TCP güvenilir bir protokoldür.")).toBe(false);
    expect(outsideTopic("kuyruk", source, "Bu cümle kaynakta yok.")).toBe(false);
  });
});
