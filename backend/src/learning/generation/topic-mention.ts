/** Is a question's source sentence about the topic the student wrote? A part is up to 1200 characters and
 *  may hold several sections, so "the part names the topic" does not say that the sentence does. The answer
 *  only adds a note to the question; it never removes one. */
import { sentenceSpans } from "./source-pool";
import { sameRoot, words } from "./roots";

/** Sentences on each side of the quoted one, as the ai-service's topic window (quiz_engine.TOPIC_WINDOW). */
const WINDOW = 4;
const FILLER = new Set("nedir nasil hangi hakkinda konusu ile icin".split(" "));

/** "TCP ve UDP", "yığın, kuyruk": any one of them is enough; the words of one must all be there. */
const alternatives = (topic: string): string[][] =>
  String(topic)
    .split(/,|;|\/|\s+(?:ve|veya|ile|and|or)\s+/iu)
    .map((part) => words(part).filter((w) => w.length >= 2 && !FILLER.has(w)))
    .filter((list) => list.length);

/** True when neither the quoted sentence, the sentences around it nor the source's location name the topic. */
export function outsideTopic(topic: string, source: string, quote: string): boolean {
  const wanted = alternatives(topic);
  const flat = (s: string) => s.replace(/\s+/g, " ").trim();
  const sentences = sentenceSpans(source).map(([a, b]) => source.slice(a, b));
  const at = sentences.findIndex((s) => flat(s).includes(flat(quote)) || flat(quote).includes(flat(s)));
  if (!wanted.length || at < 0) return false;
  const near = words(sentences.slice(Math.max(0, at - WINDOW), at + WINDOW + 1).join(" "));
  return !wanted.some((list) => list.every((t) => near.some((w) => sameRoot(t, w))));
}
