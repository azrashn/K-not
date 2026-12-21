import { TtlLru } from "../../src/knowledge/links-cache";
import { build, alice, bob, mallory } from "../support/knowledge-fakes";

const key = (id: string, v: string) => `documents/${id}/pages.${v}.json`;
const ids = (r: any) => r.materials.map((m: any) => m.id).sort();

describe("materyal listesi önbelleği (S1b)", () => {
  test("ikinci çağrıda veritabanı okunmaz ama requireMember her istekte çalışır", async () => {
    const t = build();
    await t.svc.list(alice, "c1");
    const checks = t.calls.requireMember;
    await t.svc.list(alice, "c1");
    await t.svc.list(alice, "c1");
    expect(t.calls.documentFind).toBe(1);
    expect(t.calls.requireMember).toBe(checks + 2);
  });

  test("yetkisiz kullanıcı önbellekteki listeyi alamaz", async () => {
    const t = build();
    await t.svc.list(alice, "c1");
    await expect(t.svc.list(mallory, "c1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    // A member removed from the course loses the cached list at once.
    t.members.delete("bob");
    await t.svc.list(alice, "c1");
    await expect(t.svc.list(bob, "c1")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("liste kullanıcıya özeldir: başkasının özel dosyası görünmez", async () => {
    const t = build();
    t.files.push({ id: "f1", courseId: "c1", ownerId: "alice", kind: "TXT", title: "özel", sha256: "a", segments: [] });
    expect(ids(await t.svc.list(alice, "c1"))).toContain("file_f1");
    expect(ids(await t.svc.list(bob, "c1"))).not.toContain("file_f1");
    expect(ids(await t.svc.list(alice, "c1"))).toContain("file_f1");
  });

  test("30 sn sonra liste yeniden okunur", async () => {
    const t = build();
    let now = 0;
    (t.svc as any).materialCache = new TtlLru(200, 30_000, () => now);
    await t.svc.list(alice, "c1");
    now = 29_000;
    await t.svc.list(alice, "c1");
    expect(t.calls.documentFind).toBe(1);
    now = 31_000;
    await t.svc.list(alice, "c1");
    expect(t.calls.documentFind).toBe(2);
  });

  test("yükleme, yeniden adlandırma ve silme önbelleği temizler", async () => {
    const t = build();
    await t.svc.list(alice, "c1");
    t.files.push({ id: "f2", courseId: "c1", ownerId: "alice", kind: "TXT", title: "eski ad", sha256: "b", segments: [] });
    // A list cached before the change still hides the file...
    expect(ids(await t.svc.list(alice, "c1"))).not.toContain("file_f2");
    // ...rename sees it (it reads fresh) and clears the cache, so the new title shows up at once.
    await t.svc.rename(alice, "c1", "file_f2", "yeni ad");
    const listed: any = await t.svc.list(alice, "c1");
    expect(listed.materials.find((m: any) => m.id === "file_f2").title).toBe("yeni ad");
    const loads = t.calls.documentFind;
    await t.svc.remove(alice, "c1", "file_f2");
    const after = await t.svc.list(alice, "c1");
    expect(ids(after)).not.toContain("file_f2");
    expect(t.calls.documentFind).toBe(loads + 2); // remove reads fresh, the list reloads after the change
  });

  test("silme başkasının önbelleğinde kalan eski listeye güvenmez", async () => {
    const t = build();
    t.files.push({ id: "f3", courseId: "c1", ownerId: "alice", kind: "TXT", title: "x", sha256: "c", segments: [] });
    await t.svc.list(alice, "c1"); // cached with f3
    t.files.length = 0; // gone behind the cache (e.g. removed by another process)
    await expect(t.svc.remove(alice, "c1", "file_f3")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("ask: önbellekteki eski listeye güvenmez, silinen belgenin kanıtı dönmez", async () => {
    const t = build();
    t.pageText[key("d1", "v1")] = "Türev değişim oranıdır.";
    await t.svc.list(alice, "c1"); // list cached
    t.docs[0].deletedAt = new Date();
    // The cached list (<30 s) still has the document; ask reads fresh and must not answer from it.
    await expect(t.ask(alice)).rejects.toBeDefined();
  });
});
