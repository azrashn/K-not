/** Ö1: sentence-level support reaches the browser unchanged and survives a reopened conversation.
 *  Real SQL and HTTP; the AI response is the contract sample the AI service's pytest checks
 *  against its real output (ai-service/tests/unit/test_sentence_support.py). */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Harness } from "../support/harness";

const fixture = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../../ai-service/tests/contract/explain_sentences_response.json"), "utf8"),
);
const h = new Harness();
beforeAll(() => h.start());
afterAll(() => h.stop());
beforeEach(async () => {
  await h.reset();
  const location = { kind: "text", section: 1 };
  const text = fixture.evidence[0].text;
  await h.prisma.studyMaterial.create({
    data: {
      id: "graph-notes",
      courseId: h.world.courses.vy,
      ownerId: h.world.users.ayse,
      kind: "TXT",
      title: "Graf notu",
      filename: "graf.txt",
      sha256: "a".repeat(64),
      segments: [{ text, location }],
    },
  });
  h.ai.on("POST", "/api/v1/knowledge/state", () => ({ status: 200, body: { versions: {} } }));
  h.ai.on("POST", "/api/v1/knowledge/index", () => ({ status: 200, body: { indexed: 1 } }));
  h.ai.on("POST", "/api/v1/knowledge/search", (r) => {
    const m = r.body.materials[0];
    const id = createHash("sha256").update(m.id + m.version + JSON.stringify(location) + text).digest("hex");
    return {
      status: 200,
      body: { evidence: [{ id, text, location, material_id: m.id, version: m.version, kind: m.kind }], associations: [], conflicts: [] },
    };
  });
});

const route = () => `/courses/${h.world.courses.vy}/knowledge`;
const explain = (body: object) => h.ai.on("POST", "/api/v1/knowledge/explain", () => ({ status: 200, body }));
const ask = async () =>
  (await h.http().post(route() + "/answers").set(await h.as("ayse")).send({ question: "Arama nedir?" }).expect(200)).body;
const reopen = async (chat: string) =>
  (await h.http().get(route() + "/conversations/" + chat).set(await h.as("ayse")).expect(200)).body.messages[1].payload;
const generated = { ...fixture.response, llm_used: true, claims: fixture.model_output.claims, steps: [], steps_status: "SKIPPED" };

test("the sentence list reaches the browser and its positions match the answer it sends", async () => {
  explain(generated);
  const body = await ask();
  expect(body.sentence_support).toEqual(fixture.response.sentence_support);
  expect(body.sentence_support_summary).toEqual({ total: 5, found: 3, not_compared: 1 });
  const points = Array.from(body.answer as string);
  for (const s of body.sentence_support) expect(points.slice(s.start, s.end).join("")).toBe(s.text);
});

test("a reopened conversation keeps the sentence list", async () => {
  explain(generated);
  const payload = await reopen((await ask()).chat_id);
  expect(payload.answer).toBe(fixture.response.answer);
  expect(payload.sentence_support).toEqual(fixture.response.sentence_support);
  expect(payload.sentence_support_summary).toEqual(fixture.response.sentence_support_summary);
});

test("board steps added later do not remove the sentence list", async () => {
  explain({ ...generated, steps_status: "PENDING" });
  const body = await ask();
  h.ai.on("POST", "/api/v1/knowledge/explain/steps", () => ({
    status: 200,
    body: {
      steps_status: "MODEL",
      steps: [{ board: "Kuyruk", speech: "Arama bir kuyruk kullanır.", formula: null, mark: null, sources: [body.evidence[0].id], source_ids: [1] }],
    },
  }));
  const steps = await h.http().post(route() + "/answers/" + body.conversation_id + "/steps").set(await h.as("ayse")).expect(200);
  expect(steps.body.steps_status).toBe("MODEL");
  const payload = await reopen(body.chat_id);
  expect(payload.steps).toEqual(steps.body.steps);
  expect(payload.sentence_support).toEqual(fixture.response.sentence_support);
});

test("an older message without the fields opens and can be continued", async () => {
  const { sentence_support, sentence_support_summary, ...old } = generated;
  explain(old);
  const first = await ask();
  expect(first).not.toHaveProperty("sentence_support");
  const payload = await reopen(first.chat_id);
  expect(payload.answer).toBe(fixture.response.answer);
  expect(payload).not.toHaveProperty("sentence_support");
  expect(payload).not.toHaveProperty("sentence_support_summary");
  explain(generated);
  const next = await h.http().post(route() + "/answers").set(await h.as("ayse"))
    .send({ question: "Kuyruk nedir?", chat_id: first.chat_id }).expect(200);
  expect(next.body.sentence_support).toHaveLength(5);
});
