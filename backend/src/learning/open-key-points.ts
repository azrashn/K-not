/** The source sentences an open answer is compared with by the student ("kendin işaretle"). Nothing is
 *  graded: the sentences are exact source text (only wrapped lines are joined), picked without a model. */
import { rubricTerms } from "./answer-match";

export const KEY_POINTS_MAX = 4;
/** A sentence beside the quoted one is listed only when it shares this many key terms with the question
 *  and the quote; an unrelated sentence would read as something the student left out. */
const SHARED_TERMS = 2;
/** Shorter pieces are headings or page furniture, not something an answer can say. */
const MIN_WORDS = 4;

const LIST_MARK = /^\s*(?:[-*•▪]|\d{1,2}[.)])\s+/u;
const ENDED = /[.!?…:]["'”’)\]]*$/u;

/** Sentences of a source text. A line break ends one only at a blank line, a list item or after a full
 *  stop: PDF text is wrapped in the middle of sentences. */
function sentencesOf(text: string): string[] {
  const blocks: string[] = [];
  let open = "";
  let lastWords = 0;
  for (const line of String(text ?? "").split("\n")) {
    const next = line.trim();
    // A short line followed by a capital is a heading, not a wrapped sentence.
    const heading = lastWords < MIN_WORDS && /^\p{Lu}/u.test(next);
    if (open && (!next || LIST_MARK.test(line) || ENDED.test(open) || heading)) {
      blocks.push(open);
      open = "";
    }
    lastWords = next.split(/\s+/).length;
    if (next) open = open ? `${open} ${next}` : next.replace(LIST_MARK, "");
  }
  if (open) blocks.push(open);
  return blocks.flatMap((b) => b.split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"“(])/u)).map((s) => s.trim()).filter(Boolean);
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** The quoted sentence and up to three related ones, in source order. */
export function openKeyPoints(source: string, quote: string, question: string): string[] {
  const wanted = flat(String(quote ?? ""));
  if (!wanted) return [];
  const all = sentencesOf(source);
  const quoted = new Set(all.flatMap((s, i) => (flat(s).includes(wanted) || (wanted.includes(flat(s)) && s.split(/\s+/).length >= MIN_WORDS) ? [i] : [])));
  if (!quoted.size) return [wanted];
  const terms = new Set(rubricTerms(question).concat(rubricTerms(wanted)));
  const anchor = Math.min(...quoted);
  const related = all
    .map((s, i) => ({ i, shared: rubricTerms(s).filter((t) => terms.has(t)).length, words: s.split(/\s+/).length }))
    .filter((x) => !quoted.has(x.i) && x.words >= MIN_WORDS && x.shared >= SHARED_TERMS)
    .sort((a, b) => b.shared - a.shared || Math.abs(a.i - anchor) - Math.abs(b.i - anchor))
    .slice(0, Math.max(0, KEY_POINTS_MAX - quoted.size));
  return [...quoted, ...related.map((x) => x.i)]
    .sort((a, b) => a - b)
    .slice(0, KEY_POINTS_MAX)
    .map((i) => all[i]);
}
