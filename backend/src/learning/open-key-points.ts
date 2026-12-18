/** The source sentences an open answer is compared with by the student ("kendin işaretle"). Nothing is
 *  graded: the sentences are exact source text (only wrapped lines are joined), picked without a model. */
import { rubricTerms } from "./answer-match";

export const KEY_POINTS_MAX = 4;
export const KEY_POINTS_MIN = 3;
/** A sentence beside the quoted one is listed only when it shares this many key terms with the question
 *  and the quote; an unrelated sentence would read as something the student left out. */
const SHARED_TERMS = 2;
/** Shorter pieces are headings or page furniture, not something an answer can say. */
const MIN_WORDS = 4;

const LIST_MARK = /^\s*(?:[-*•▪]|\d{1,2}[.)])\s+/u;
const ENDED = /[.!?…:]["'”’)\]]*$/u;

/** Sentences of a source text, each with the number of the section (heading) it stands under. A line break
 *  ends a sentence only at a blank line, a list item, a heading or after a full stop: PDF text is wrapped in
 *  the middle of sentences. */
function sentencesOf(text: string): { text: string; section: number }[] {
  const blocks: { text: string; section: number }[] = [];
  let open = "";
  let section = 0;
  let lastWords = 0;
  const close = () => {
    if (open) blocks.push({ text: open, section });
    open = "";
  };
  for (const line of String(text ?? "").split("\n")) {
    const next = line.trim();
    const marked = next.startsWith("#");
    // A short line followed by a capital is a heading, not a wrapped sentence.
    const heading = lastWords < MIN_WORDS && /^\p{Lu}/u.test(next);
    if (open && (!next || marked || LIST_MARK.test(line) || ENDED.test(open) || heading)) {
      if (heading && !ENDED.test(open)) section++;
      close();
    }
    lastWords = next.split(/\s+/).length;
    if (marked) {
      section++;
      lastWords = 0;
    } else if (next) open = open ? `${open} ${next}` : next.replace(LIST_MARK, "");
  }
  close();
  return blocks.flatMap((b) =>
    b.text.split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"“(])/u).map((s) => ({ text: s.trim(), section: b.section })).filter((s) => s.text));
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const words = (s: string) => s.split(/\s+/).length;

/** `main`: the sentence the question rests on. The others only stand in the same section, and the screen
 *  says so: they may not be part of the answer. */
export type KeyPoint = { text: string; main: boolean };

/** The quoted sentence, the related ones and, while the list is shorter than KEY_POINTS_MIN, its neighbours
 *  of the same section. The quoted sentence comes first, the others follow in source order. */
export function openKeyPoints(source: string, quote: string, question: string): KeyPoint[] {
  const wanted = flat(String(quote ?? ""));
  if (!wanted) return [];
  const all = sentencesOf(source);
  const quoted = all.flatMap((s, i) =>
    flat(s.text).includes(wanted) || (wanted.includes(flat(s.text)) && words(s.text) >= MIN_WORDS) ? [i] : []);
  if (!quoted.length) return [{ text: wanted, main: true }];
  const terms = new Set(rubricTerms(question).concat(rubricTerms(wanted)));
  const anchor = quoted[0];
  const near = (i: number) => Math.abs(i - anchor) + (i < anchor ? 0.5 : 0); // the following sentence first
  const others = all
    .map((s, i) => ({ i, shared: rubricTerms(s.text).filter((t) => terms.has(t)).length, ...s }))
    .filter((x) => !quoted.includes(x.i) && words(x.text) >= MIN_WORDS && ENDED.test(x.text));
  const picked = new Set(quoted);
  for (const x of others.filter((o) => o.shared >= SHARED_TERMS).sort((a, b) => b.shared - a.shared || near(a.i) - near(b.i)))
    if (picked.size < KEY_POINTS_MAX) picked.add(x.i);
  for (const x of others.filter((o) => o.section === all[anchor].section).sort((a, b) => near(a.i) - near(b.i)))
    if (picked.size < KEY_POINTS_MIN) picked.add(x.i);
  return [...picked]
    .sort((a, b) => a - b)
    .slice(0, KEY_POINTS_MAX)
    .map((i) => ({ text: all[i].text, main: quoted.includes(i) }))
    .sort((a, b) => Number(b.main) - Number(a.main));
}
