/** S1 measurement on real MySQL: material list (fresh read against cached) and ask() step times.
 *  Prints a table to the test log; it asserts that the work was done, never how fast it was.
 *  The AI service is the fake one, so model and retrieval times are not real. */
import { createHash } from "node:crypto";
import { KnowledgeService } from "../../src/knowledge/knowledge.service";
import { Harness, PDF } from "../support/harness";

const DOCS = 6, PAGES = 60, ROUNDS = 100;
const h = new Harness();
beforeAll(() => h.start());
afterAll(() => h.stop());

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
};
const row = (name: string, xs: number[]) => `| ${name} | ${pct(xs, 0.5).toFixed(2)} | ${pct(xs, 0.95).toFixed(2)} |`;

test("S1 ölçümü (gerçek MySQL)", async () => {
  await h.reset();
  const course = h.world.courses.vy;
  const text = "Türev bir fonksiyonun değişim oranıdır. ".repeat(75);
  for (let d = 1; d <= DOCS; d++) {
    const doc = await h.uploadOk("ayse", course, { file: Buffer.concat([PDF, Buffer.from("olcum" + d)]) });
    await h.makeReady(doc.id, Array.from({ length: PAGES }, (_, i) => `Ders ${d} sayfa ${i + 1}. ${text}`));
  }
  const indexed = new Map<string, { version: string; segments: any[] }>();
  h.ai.on("POST", "/api/v1/knowledge/state", () => ({ status: 200, body: { versions: Object.fromEntries([...indexed].map(([k, v]) => [k, v.version])) } }));
  h.ai.on("POST", "/api/v1/knowledge/index", (r) => {
    indexed.set(r.body.material.id, { version: r.body.material.version, segments: r.body.segments });
    return { status: 200, body: { indexed: r.body.segments.length } };
  });
  h.ai.on("POST", "/api/v1/knowledge/search", (r) => {
    const m = r.body.materials.find((x: any) => x.id === r.body.active_material_id) ?? r.body.materials[0];
    const s = indexed.get(m.id)!.segments[0];
    const id = s.id ?? createHash("sha256").update(m.id + m.version + JSON.stringify(s.location) + s.text).digest("hex");
    return { status: 200, body: { evidence: [{ ...s, id, material_id: m.id, version: m.version, kind: m.kind, title: m.title }] } };
  });
  h.ai.on("POST", "/api/v1/knowledge/explain", () => ({ status: 200, body: { answer: "[1] Cevap.", status: "SOURCE_EXCERPTS", llm_used: false } }));

  const svc = h.app.get(KnowledgeService);
  const lines: string[] = [];
  (svc as any).log = { log: (m: string) => lines.push(m), warn: () => undefined, error: () => undefined };
  (svc as any).limiter = { take: () => true }; // the per-minute question limit would stop the loop
  const user = { id: h.world.users.ayse, role: "USER" } as any;

  const time = async (fn: () => Promise<unknown>) => {
    const t0 = performance.now();
    await fn();
    return performance.now() - t0;
  };
  const fresh: number[] = [], cached: number[] = [], ask: number[] = [];
  const materials = await svc.materials(user, course, { fresh: true });
  expect(materials).toHaveLength(DOCS);
  for (let i = 0; i < ROUNDS; i++) fresh.push(await time(() => svc.materials(user, course, { fresh: true })));
  for (let i = 0; i < ROUNDS; i++) cached.push(await time(() => svc.materials(user, course)));
  const steps: Record<string, number[]> = {};
  for (let i = 0; i < ROUNDS; i++) {
    lines.length = 0;
    ask.push(await time(() => svc.ask(user, course, {
      question: "Türev nedir?", active_material_id: materials[i % DOCS].id, scope: { mode: "course" },
      viewport: { kind: "page", page: (i % PAGES) + 1 },
    })));
    const rec = lines.find((l) => String(l).startsWith("ask_timing "));
    if (rec) for (const [k, v] of Object.entries(JSON.parse(rec.replace("ask_timing ", "")).ms)) (steps[k] ??= []).push(v as number);
  }
  process.stdout.write([
    `S1 ölçümü: gerçek MySQL, sahte AI servisi, ${DOCS} PDF x ${PAGES} sayfa, ${ROUNDS} tekrar`,
    "| adım | p50 ms | p95 ms |", "|---|---|---|",
    row("materyal listesi (taze okuma)", fresh), row("materyal listesi (önbellekten)", cached),
    ...Object.entries(steps).map(([k, v]) => row(`ask: ${k}`, v)), row("ask: toplam", ask), "",
  ].join("\n"));
  expect(ask).toHaveLength(ROUNDS);
}, 180_000);
