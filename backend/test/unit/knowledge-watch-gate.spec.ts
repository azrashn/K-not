import { applyWatchGate } from "../../src/knowledge/watch-gate";
import { LEARNING_GUIDANCE } from "../../src/videos/learning-state";

const video = (id: string, start: number) => ({
  id,
  kind: "VIDEO",
  material_id: "video-mat",
  text: "transcript " + id,
  location: { kind: "video", start_ms: start, end_ms: start + 20000 },
});
const pdf = { id: "pdf-1", kind: "PDF", material_id: "pdf-mat", text: "page", location: { kind: "text", page: 1 } };
const learn = (source_id: string, state: any) => ({ source_id, material_id: "video-mat", state });

test("VK1: watched top evidence does not carry unwatched spans to the model", () => {
  const watched = video("w", 20000), later = video("later", 223000);
  const r = applyWatchGate([watched, later], [learn("w", "WATCHED"), learn("later", "UNWATCHED")],
    { explainNow: false, videoTarget: true });
  expect(r.guidance).toBeNull();
  expect(r.evidence.map((e) => e.id)).toEqual(["w"]);
  expect(r.withheld).toEqual([
    { source_id: "later", material_id: "video-mat", location: later.location, state: "UNWATCHED" },
  ]);
});

test("VY1: unwatched top evidence does not block an answer from a watched span", () => {
  const r = applyWatchGate([video("later", 223000), video("w", 20000)],
    [learn("later", "UNWATCHED"), learn("w", "WATCHED")], { explainNow: false, videoTarget: true });
  expect(r.guidance).toBeNull();
  expect(r.evidence.map((e) => e.id)).toEqual(["w"]);
  expect(r.withheld.map((w) => w.source_id)).toEqual(["later"]);
});

test("partially watched and unknown spans are withheld too", () => {
  const r = applyWatchGate([video("w", 0), video("p", 60000), video("u", 90000)],
    [learn("w", "WATCHED"), learn("p", "PARTIALLY_WATCHED"), learn("u", "UNKNOWN")],
    { explainNow: false, videoTarget: true });
  expect(r.evidence.map((e) => e.id)).toEqual(["w"]);
  expect(r.withheld.map((w) => w.state)).toEqual(["PARTIALLY_WATCHED", "UNKNOWN"]);
});

test.each([
  ["UNWATCHED"], ["PARTIALLY_WATCHED"],
])("no watched evidence: guidance text matches the %s state", (state) => {
  const r = applyWatchGate([video("v", 0)], [learn("v", state)], { explainNow: false, videoTarget: true });
  expect(r.guidance).toEqual({ state, message: LEARNING_GUIDANCE[state as "UNWATCHED"] });
  // The section stays listed so the student can jump to it; the model is not called.
  expect(r.evidence.map((e) => e.id)).toEqual(["v"]);
});

test("text material answers a non-video question without the unwatched span", () => {
  const r = applyWatchGate([video("v", 0), pdf], [learn("v", "UNWATCHED")], { explainNow: false, videoTarget: false });
  expect(r.guidance).toBeNull();
  expect(r.evidence.map((e) => e.id)).toEqual(["pdf-1"]);
});

test("a video-targeted question is guided even when a PDF matched", () => {
  const r = applyWatchGate([video("v", 0), pdf], [learn("v", "UNWATCHED")], { explainNow: false, videoTarget: true });
  expect(r.guidance?.state).toBe("UNWATCHED");
});

test("explain now uses all evidence", () => {
  const ev = [video("w", 0), video("later", 223000)];
  const r = applyWatchGate(ev, [learn("w", "WATCHED"), learn("later", "UNWATCHED")], { explainNow: true, videoTarget: true });
  expect(r).toEqual({ evidence: ev, withheld: [], guidance: null });
});

const spoken = (id: string, start: number, text: string) => ({ ...video(id, start), text });
const intro = spoken("intro", 20000, "Hepsinde sorunun kralı var. Sorunu nasıl güzelteceğim, değişken değiştireceksiniz.");
const second = spoken("second", 202000, "Türevine yedi, yedi yok. Yediye çarptım, yediye de böldüm.");

test("V1: a question about an unwatched section is guided, not answered from the intro", () => {
  const r = applyWatchGate([intro, second], [learn("intro", "WATCHED"), learn("second", "UNWATCHED")],
    { explainNow: false, videoTarget: true, question: "İkinci soruda hoca neden 7 ile çarpıp bölüyor?" });
  expect(r.guidance).toEqual({ state: "UNWATCHED", message: LEARNING_GUIDANCE.UNWATCHED });
  expect(r.withheld.map((w) => w.source_id)).toEqual(["second"]);
});

test("VY1 stays fixed: a question about the watched section is answered", () => {
  const r = applyWatchGate([intro, second], [learn("intro", "WATCHED"), learn("second", "UNWATCHED")],
    { explainNow: false, videoTarget: true, question: "Hoca sorunun kralı var derken ne demek istiyor?" });
  expect(r.guidance).toBeNull();
  expect(r.evidence.map((e) => e.id)).toEqual(["intro"]);
});

test("one stray unwatched word does not outweigh the watched ones", () => {
  const later = spoken("later", 90000, "Bu sorunu düzelteceksiniz, değişken değiştirme.");
  const r = applyWatchGate([intro, later], [learn("intro", "WATCHED"), learn("later", "PARTIALLY_WATCHED")],
    { explainNow: false, videoTarget: true, question: "Sorunun kralı ne, nasıl düzeltiyoruz?" });
  expect(r.guidance).toBeNull();
});

test("explain now still answers a question about an unwatched section", () => {
  const r = applyWatchGate([intro, second], [learn("intro", "WATCHED"), learn("second", "UNWATCHED")],
    { explainNow: true, videoTarget: true, question: "Hoca neden 7 ile çarpıp bölüyor?" });
  expect(r.guidance).toBeNull();
  expect(r.evidence).toHaveLength(2);
});
