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
