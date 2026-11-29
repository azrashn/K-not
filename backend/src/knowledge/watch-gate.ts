import { LEARNING_GUIDANCE, type LearningState } from "../videos/learning-state";

export interface GateEvidence {
  id: string;
  kind: string;
  material_id: string;
  location?: any;
}
export interface GateLearning {
  source_id: string;
  material_id: string;
  state: LearningState;
}
export interface WithheldVideoSource {
  source_id: string;
  material_id: string;
  location: any;
  state: LearningState;
}
export interface WatchGateResult<E extends GateEvidence> {
  /** Evidence the model, board steps and the claim check may use. */
  evidence: E[];
  /** Video spans the student has not (fully) watched; never sent to the model. */
  withheld: WithheldVideoSource[];
  /** Set when nothing watched remains to answer from. */
  guidance: { state: LearningState; message: string } | null;
}

/**
 * Video watch gate for course answers.
 *
 * Without an explicit "explain now", a video span is usable only when the
 * recorded unique playback covers it completely. Unwatched, partially watched
 * and unknown spans are removed from the evidence (they would otherwise leak
 * content from later in the video). The answer is still produced when watched
 * video evidence remains, or when independent text evidence remains and the
 * question does not target the video. Otherwise the student is guided to the
 * section, with the text that matches the primary span's state.
 */
export function applyWatchGate<E extends GateEvidence>(
  evidence: E[],
  learning: GateLearning[],
  opts: { explainNow: boolean; videoTarget: boolean },
): WatchGateResult<E> {
  if (opts.explainNow) return { evidence, withheld: [], guidance: null };
  const states = new Map(learning.map((l) => [l.source_id, l.state]));
  const blocked = (e: E) =>
    e.kind === "VIDEO" && states.get(e.id) !== "WATCHED";
  const withheldEvidence = evidence.filter(blocked);
  if (!withheldEvidence.length) return { evidence, withheld: [], guidance: null };
  const withheld = withheldEvidence.map((e) => ({
    source_id: e.id,
    material_id: e.material_id,
    location: e.location ?? null,
    state: states.get(e.id) ?? ("UNKNOWN" as LearningState),
  }));
  const kept = evidence.filter((e) => !blocked(e));
  const watchedVideo = kept.some((e) => e.kind === "VIDEO");
  const independentText = kept.some(
    (e) => e.kind !== "VIDEO" && !e.location?.empty,
  );
  if (watchedVideo || (independentText && !opts.videoTarget))
    return { evidence: kept, withheld, guidance: null };
  // Nothing watched to answer from: guide without calling the model. The
  // full list stays visible so the student can jump to the section.
  const state = withheld[0].state;
  return {
    evidence,
    withheld,
    guidance: { state, message: LEARNING_GUIDANCE[state] },
  };
}
