import { LEARNING_GUIDANCE, type LearningState } from "../videos/learning-state";

export interface GateEvidence {
  id: string;
  kind: string;
  material_id: string;
  location?: any;
  text?: string;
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
  opts: { explainNow: boolean; videoTarget: boolean; question?: string },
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
  const asksUnwatched = opts.videoTarget
    ? unwatchedFocus(opts.question, kept, withheldEvidence)
    : null;
  if (!asksUnwatched && (watchedVideo || (independentText && !opts.videoTarget)))
    return { evidence: kept, withheld, guidance: null };
  // Nothing watched to answer from, or the question is about a section that
  // is not watched yet: guide without calling the model. The full list stays
  // visible so the student can jump to the section.
  const state = asksUnwatched
    ? (states.get(asksUnwatched.id) ?? ("UNKNOWN" as LearningState))
    : withheld[0].state;
  return {
    evidence,
    withheld,
    guidance: { state, message: LEARNING_GUIDANCE[state] },
  };
}

// Words that say who asks or how, not what about ("Hoca neden … söylüyor?").
const GENERIC = new Set(
  (
    "hoca hocam soru soruda sorusu neden niye nasıl nedir ne niçin hangi kaç burada şurada " +
    "diyor dedi söylüyor söyledi anlatıyor yapıyor ediyor istiyor demek derken video videoda " +
    "kısım kısımda bölüm bölümde şimdi sonra önce acaba bir bu şu o ile ve veya için gibi mi mı mu mü " +
    "why how what which does did the and with teacher says said video part"
  ).split(" "),
);
const NUMBER_WORDS: Record<string, string> = {
  "0": "sıfır", "1": "bir", "2": "iki", "3": "üç", "4": "dört", "5": "beş",
  "6": "altı", "7": "yedi", "8": "sekiz", "9": "dokuz", "10": "on",
};
const KEY = 5;

const words = (text: string) =>
  text.toLocaleLowerCase("tr").match(/[\p{L}\p{N}]+/gu) ?? [];

/** A question word and the forms a transcript may use for it: "7" is spoken as "yedi". */
function forms(token: string): string[] {
  return /^\d+$/.test(token) && NUMBER_WORDS[token] ? [token, NUMBER_WORDS[token]] : [token];
}

function occurs(token: string, text: string[]): boolean {
  return forms(token).some((f) => {
    const key = f.slice(0, KEY);
    return text.some((w) => (key.length < KEY ? w === f || w.startsWith(f) : w.startsWith(key)));
  });
}

/**
 * The withheld span a question is about, when its distinctive words are heard
 * only in sections the student has not watched yet (retest V1: "İkinci soruda
 * hoca neden 7 ile çarpıp bölüyor?" with only the intro watched; the model
 * made an answer up from the intro). A number heard only there decides it on
 * its own; otherwise more of the question's words must be unwatched-only than
 * watched, so a question about a watched span with one stray word still gets
 * its answer (VY1).
 */
function unwatchedFocus<E extends GateEvidence>(
  question: string | undefined,
  kept: E[],
  withheld: E[],
): E | null {
  if (!question) return null;
  const terms = [...new Set(words(question))].filter(
    (t) => !GENERIC.has(t) && (t.length >= 3 || /^\d+$/.test(t)),
  );
  if (!terms.length) return null;
  const keptWords = kept.flatMap((e) => words(e.text ?? ""));
  const heldWords = withheld.map((e) => words(e.text ?? ""));
  const onlyHeld = terms.filter(
    (t) => !occurs(t, keptWords) && heldWords.some((w) => occurs(t, w)),
  );
  const inKept = terms.filter((t) => occurs(t, keptWords));
  const number = onlyHeld.some((t) => /^\d+$/.test(t));
  if (!onlyHeld.length || (!number && onlyHeld.length <= inKept.length)) return null;
  return withheld.find((e) => onlyHeld.some((t) => occurs(t, words(e.text ?? "")))) ?? null;
}
