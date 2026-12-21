/** Times the steps of KnowledgeService.ask() with the same 10 questions, no MySQL and no AI service.
 *  Storage is real (page records are files on disk); the database and the AI service are in-memory stand-ins
 *  with no delay, so the numbers show only the work done inside the backend process.
 *  Run:  npx ts-node -T scripts/measure-ask.ts [rounds]   (default 20 rounds of 10 questions) */
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { KnowledgeService } from "../src/knowledge/knowledge.service";
import { LocalStorage, pagesKey } from "../src/storage/storage";

const DOCS = 6,
  PAGES = 60,
  CHARS = 3000;
const ROUNDS = Number(process.argv[2] || 20);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const pageText = (d: number, p: number) =>
  `Ders ${d} sayfa ${p}. ` + "Türev bir fonksiyonun değişim oranıdır. ".repeat(Math.ceil(CHARS / 40)).slice(0, CHARS);
const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
};

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "knot-measure-"));
  const storage = new LocalStorage({ storageRoot: root } as any);
  const docs: any[] = [];
  for (let d = 1; d <= DOCS; d++) {
    const id = "doc" + d;
    const pages = Array.from({ length: PAGES }, (_, i) => ({ page: i + 1, text: pageText(d, i + 1) }));
    const key = pagesKey(id, "v1");
    await fs.mkdir(path.dirname(path.join(root, key)), { recursive: true });
    await fs.writeFile(path.join(root, key), JSON.stringify({ pages }));
    docs.push({
      id, title: "Ders notu " + d, status: "READY", indexingVersion: "v1", contentSha256: sha(id),
      updatedAt: new Date(0), pageCount: PAGES, ownerId: "u1", visibility: "COURSE", courseId: "c1", deletedAt: null,
    });
  }
  const indexed = new Map<string, { version: string; segments: any[] }>();
  const prisma: any = {
    document: { findMany: async () => docs },
    video: { findMany: async () => [] },
    studyMaterial: { findMany: async () => [] },
    transcriptCorrection: { findMany: async () => [] },
    videoProgress: { findMany: async () => [] },
  };
  const ai: any = {
    call: async (_m: string, p: string, o: any) => {
      const b = o.body;
      if (p.endsWith("/state"))
        return { kind: "response", status: 200, body: { versions: Object.fromEntries([...indexed].map(([k, v]) => [k, v.version])) } };
      if (p.endsWith("/index")) {
        indexed.set(b.material.id, { version: b.material.version, segments: b.segments });
        return { kind: "response", status: 200, body: {} };
      }
      if (p.endsWith("/search")) {
        const m = b.materials.find((x: any) => x.id === b.active_material_id) || b.materials[0];
        const seg = indexed.get(m.id)!.segments[0];
        return { kind: "response", status: 200, body: { evidence: [{ ...seg, material_id: m.id, version: m.version, kind: "PDF", title: m.title }] } };
      }
      return { kind: "response", status: 200, body: { answer: "Cevap.", status: "SOURCE_EXCERPTS" } };
    },
  };
  const access: any = { requireMember: async () => undefined };
  const history: any = {
    thread: async () => ({ id: "t1" }),
    save: async () => "m1",
    message: async () => null,
    last: async () => null,
  };
  const svc = new KnowledgeService(prisma, access, ai, storage, {} as any, history);
  const lines: string[] = [];
  (svc as any).log = { log: (m: string) => lines.push(m) };
  (svc as any).limiter = { take: () => true }; // the per-minute question limit would stop the loop

  const total: number[] = [];
  const steps: Record<string, number[]> = {};
  let storageReads = 0, parses = 0, secondPlusReads = 0, secondPlusParses = 0, n = 0;
  for (let r = 0; r < ROUNDS; r++)
    for (let q = 0; q < 10; q++) {
      const active = "pdf_doc" + ((q % DOCS) + 1);
      const t0 = performance.now();
      await svc.ask({ id: "u1", role: "STUDENT" } as any, "c1", {
        question: "Türev nedir?", active_material_id: active, scope: { mode: "course" },
        viewport: { kind: "page", page: (q % PAGES) + 1 },
      });
      total.push(performance.now() - t0);
      const rec = JSON.parse(lines.pop()!.replace("ask_timing ", ""));
      for (const [k, v] of Object.entries(rec.ms)) (steps[k] ??= []).push(v as number);
      storageReads += rec.storage_reads; parses += rec.page_parses;
      if (n++ >= 1) { secondPlusReads += rec.storage_reads; secondPlusParses += rec.page_parses; }
    }
  steps["toplam"] = total;
  console.log(`soru sayisi: ${total.length} (${ROUNDS} tur x 10), ${DOCS} PDF x ${PAGES} sayfa`);
  console.log("| adim | p50 ms | p95 ms |\n|---|---|---|");
  for (const k of ["materyal_oku", "baglam_kur", "getir", "dogrulama", "model", "kaydet", "toplam"])
    console.log(`| ${k} | ${pct(steps[k], 0.5).toFixed(2)} | ${pct(steps[k], 0.95).toFixed(2)} |`);
  console.log(`depo okuma toplam: ${storageReads}, ayrıştırma toplam: ${parses}, ilk sorudan sonrakilerde okuma: ${secondPlusReads}, ayrıştırma: ${secondPlusParses}`);
  await fs.rm(root, { recursive: true, force: true });
}
main().catch((e) => { console.error(e); process.exit(1); });
