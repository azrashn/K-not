import { build, alice, bob, mallory } from "../support/knowledge-fakes";

const key = (id: string, v: string) => `documents/${id}/pages.${v}.json`;

describe("sayfa/parça önbelleği (S1a)", () => {
  test("aynı derste ikinci ve sonraki sorularda depo okuma ve ayrıştırma 0", async () => {
    const t = build();
    t.pageText[key("d1", "v1")] = "Türev değişim oranıdır.";
    await t.ask(alice);
    const before = { ...t.svc.pageReads };
    expect(before.storage).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) await t.ask(alice);
    expect(t.svc.pageReads).toEqual(before); // 0 more reads, 0 more JSON.parse
    expect(t.svc.cacheStats.pageHits).toBeGreaterThanOrEqual(5);
  });

  test("belge yeniden indekslenince eski veri dönmez", async () => {
    const t = build();
    t.pageText[key("d1", "v1")] = "ESKI metin";
    t.pageText[key("d1", "v2")] = "YENI metin";
    const first: any = await t.ask(alice);
    expect(first.evidence[0].text).toContain("ESKI");
    // Reindexed: the document row now points at v2 (and its content hash changes).
    Object.assign(t.docs[0], { indexingVersion: "v2", contentSha256: "x".repeat(64) });
    const second: any = await t.ask(alice);
    expect(second.evidence[0].text).toContain("YENI");
    expect(second.evidence[0].text).not.toContain("ESKI");
  });

  test("silinen belgenin verisi sunulmaz", async () => {
    const t = build();
    t.pageText[key("d1", "v1")] = "Türev değişim oranıdır.";
    await t.ask(alice);
    t.docs[0].deletedAt = new Date();
    await expect(t.ask(alice)).rejects.toBeDefined();
    await expect(t.svc.preview(alice, "c1", "pdf_d1")).rejects.toBeDefined();
  });

  test("yetkisiz kullanıcı önbellekten veri alamaz", async () => {
    const t = build();
    t.pageText[key("d1", "v1")] = "Gizli ders notu.";
    await t.ask(alice); // fills the cache
    const reads = { ...t.svc.pageReads };
    await expect(t.ask(mallory)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(t.svc.preview(mallory, "c1", "pdf_d1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(t.svc.pageReads).toEqual(reads);
    // Membership is checked on every request, also for members whose data is already cached.
    const checks = t.calls.requireMember;
    await t.ask(bob);
    expect(t.calls.requireMember).toBeGreaterThan(checks);
  });
});
