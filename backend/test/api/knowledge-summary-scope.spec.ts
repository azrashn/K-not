/** Ö3 over real SQL and HTTP: "summary only" materials reach the search as the pages their verified summary
 *  quotes; the summary is made once per material version; a failed summary is a clear error. AI service is fake. */
import { Harness } from "../support/harness";

const h = new Harness();
beforeAll(() => h.start());
afterAll(() => h.stop());

const SEGMENTS = [
  { text: "Buharlaşma sıvı suyu gaza çevirir ve yüzeyde olur.", location: { kind: "text", section: 1 } },
  { text: "Isıtılan suyun buharlaşması hızlanır, tuz geride kalır.", location: { kind: "text", section: 2 } },
];

beforeEach(async () => {
  await h.reset();
  for (const [id, title] of [["notes", "Fizik notları"], ["extra", "Ek okuma"]]) {
    await h.prisma.studyMaterial.create({
      data: {
        id, courseId: h.world.courses.vy, ownerId: h.world.users.ayse, kind: "TXT", title,
        filename: `${id}.txt`, sha256: (id === "notes" ? "a" : "b").repeat(64), segments: SEGMENTS,
      },
    });
  }
  h.ai.on("POST", "/api/v1/knowledge/state", () => ({ status: 200, body: { versions: {} } }));
  h.ai.on("POST", "/api/v1/knowledge/index", () => ({ status: 200, body: { indexed: 2 } }));
  h.ai.on("POST", "/api/v1/knowledge/summary", () => ({
    status: 200,
    body: { items: [{ text: "Isıtma buharlaşmayı hızlandırır.", quote: "suyun buharlaşması hızlanır", source_index: 2 }] },
  }));
  h.ai.on("POST", "/api/v1/knowledge/search", () => ({ status: 200, body: { evidence: [], associations: [], conflicts: [] } }));
  h.ai.on("POST", "/api/v1/knowledge/explain", () => ({ status: 200, body: { status: "NO_EVIDENCE", answer: "", llm_used: false } }));
});

async function asAyse(scope: unknown, status: number) {
  return h.http().post(`/courses/${h.world.courses.vy}/knowledge/answers`).set(await h.as("ayse")).send({ question: "Buharlaşma nedir?", scope }).expect(status);
}

test("a summary-only material reaches the search as the page its verified summary quotes; the other is read in full", async () => {
  const r = await asAyse({ mode: "selected", material_ids: ["file_notes", "file_extra"], summary_only_ids: ["file_notes"] }, 200);
  const summary = h.ai.calls("POST", "/api/v1/knowledge/summary");
  expect(summary).toHaveLength(1);
  const quotedId = summary[0].body.evidence[1].id;                         // source_index 2
  const search = h.ai.calls("POST", "/api/v1/knowledge/search").at(-1)!.body;
  expect(search.summary_source_ids).toEqual({ file_notes: [quotedId] });
  // The list order is the server's own; only each material's mode matters here.
  expect(Object.fromEntries(r.body.retrieval.searched.map((m: any) => [m.id, m.mode]))).toEqual({ file_notes: "SUMMARY_ONLY", file_extra: "FULL" });
  expect(r.body.retrieval.searched).toHaveLength(2);
});

test("the summary is made once: the next question uses the same pages without a model call", async () => {
  const scope = { mode: "selected", material_ids: ["file_notes"], summary_only_ids: ["file_notes"] };
  await asAyse(scope, 200);
  await asAyse(scope, 200);
  expect(h.ai.calls("POST", "/api/v1/knowledge/summary")).toHaveLength(1);
  const searches = h.ai.calls("POST", "/api/v1/knowledge/search");
  expect(searches.at(-1)!.body.summary_source_ids).toEqual(searches.at(-2)!.body.summary_source_ids);
});

test("without summary-only materials nothing changes: no summary call, no new search field, every material FULL", async () => {
  const r = await asAyse({ mode: "selected", material_ids: ["file_notes"] }, 200);
  expect(h.ai.calls("POST", "/api/v1/knowledge/summary")).toHaveLength(0);
  expect(h.ai.calls("POST", "/api/v1/knowledge/search").at(-1)!.body).not.toHaveProperty("summary_source_ids");
  expect(r.body.retrieval.searched[0].mode).toBe("FULL");
});

test("no verifiable summary: the question fails with the file's name and what to do; nothing is searched", async () => {
  h.ai.on("POST", "/api/v1/knowledge/summary", () => ({
    status: 200, body: { items: [{ text: "Uydurma bir özet maddesi.", quote: "hiçbir yerde yok", source_index: 1 }] },
  }));
  const r = await asAyse({ mode: "selected", material_ids: ["file_notes"], summary_only_ids: ["file_notes"] }, 502);
  expect(r.body.error).toMatchObject({ code: "GENERATION_FAILED", details: { material_id: "file_notes", reason: "SUMMARY_FAILED" } });
  expect(r.body.error.message).toContain("“Fizik notları” dosyasının özeti çıkarılamadı");
  expect(h.ai.calls("POST", "/api/v1/knowledge/search")).toHaveLength(0);
});

test("a summary-only material outside the searched ones, or a bad id, is 422", async () => {
  await asAyse({ mode: "selected", material_ids: ["file_extra"], summary_only_ids: ["file_notes"] }, 422);
  await asAyse({ mode: "course", summary_only_ids: ["../x"] }, 422);
  expect(h.ai.calls("POST", "/api/v1/knowledge/summary")).toHaveLength(0);
});
