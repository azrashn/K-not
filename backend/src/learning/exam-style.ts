/** Past-exam style profile. Pure and deterministic: no model call, so the same exam always gives
 *  the same profile. Only the derived profile is stored; the exam text is discarded after parsing.
 *  Question numbering is required, so an unnumbered file is refused rather than guessed. */
export const EXAM_TEXT_MAX = 20000;
export const EXAM_QUESTIONS_MAX = 60;

export type ExamFormat = "MULTIPLE_CHOICE" | "TRUE_FALSE" | "CALCULATION" | "OPEN";
/** What a question asks for, read from its wording. A question that matches no pattern is not counted. */
export type ExamAsk = "COMPARISON" | "CALCULATION" | "REASONING" | "DEFINITION";
export const EXAM_ASKS: ExamAsk[] = ["REASONING", "COMPARISON", "CALCULATION", "DEFINITION"];

export type ExamProfile = {
  /** Missing in styles saved before it existed (the exam text is not kept, so it cannot be recounted). */
  asks?: Record<ExamAsk, number>;
  question_count: number;
  formats: Record<ExamFormat, number>;
  calculation_share: number;
  average_stem_chars: number;
  sample_stems: string[];
  topic_terms: string[];
};

// The number may stand alone on its line ("1)"), with the text below it.
const QUESTION_START = /^\s*(\d{1,2})[.)](?:\s+(.*?))?\s*$/;
// A lettered or roman part that carries its own points is a question of its own, not a choice.
const SCORED_PART = /^\s*(?:[a-h]|[ivx]{1,4})[.)]\s*(\(\s*\d+\s*(?:pts?|points?|puan|p)\.?\s*\).*)$/i;
const OPTION_LINE = /^\s*[A-Ea-e][.)]\s+\S/;
const INLINE_OPTION = /(?:^|\s)[A-E]\)\s+\S/g;
/** Words of the question and of the exam paper, never a subject. Includes the list from
 *  origin/feature/quiz-quality-overhaul (Fatih): header and scoring words. */
export const TOPIC_STOP = new Set([
  "aşağıdaki", "aşağıda", "verilen", "olarak", "hangisi", "hangileri", "nedir", "bulunuz",
  "hesaplayınız", "hesaplayın", "açıklayınız", "açıklayın", "şıklardan", "şıklar", "doğru", "yanlış",
  "olan", "olanı", "için", "ile", "gibi", "daha", "içinde", "bunların", "değildir", "karşılık",
  "following", "which", "calculate", "explain", "answer", "question", "true", "false",
  // Exam boilerplate (Fatih): header lines and scoring, never a subject.
  "puan", "puanı", "puanlık", "soru", "sorular", "sorusu", "soruları", "cevap", "cevaplayınız", "cevabı",
  "adı", "soyadı", "soyad", "tarih", "numara", "numarası", "öğrenci", "sınav", "sınavı", "süre", "dakika",
  "points", "point", "marks", "name", "date", "student", "exam", "midterm", "final", "total", "score",
  "page", "please", "write", "each", "both", "part", "show", "your", "work", "minutes",
  // Question words and instructions.
  "hangi", "hangisidir", "hangileridir", "nelerdir", "neler", "nasıl", "neden", "niçin", "nedeni",
  "nedenini", "nedenleri", "kaçtır", "kısaca", "kısaltması", "yazınız", "yazın", "yazıp", "veriniz",
  "belirtiniz", "belirtin", "tanımlayınız", "tanımlayın", "karşılaştırınız", "listeleyiniz", "sıralayınız",
  "gösteriniz", "çiziniz", "doldurunuz", "işaretleyiniz", "eşleştiriniz", "tamamlayınız", "örnek",
  "örnekler", "örneği", "örnekle", "örnekleyiniz", "açıklama", "açıklaması", "midir", "mıdır", "mudur",
  "müdür", "değil", "şekilde", "durumunda", "arasındaki", "farkı", "farkları", "aşağıdakilerden",
  "yukarıdaki", "boşluk", "boşluğa", "boşlukları", "kullanarak", "olduğunu", "olduğu", "puanlar", "toplam",
  "tarihi", "cevaplar", "cevapları", "describe", "define", "compare", "briefly", "below",
]);
/** "Ability" verb forms (çalışabilmesinin, yapılabilmesi) describe an action, never a topic. */
const VERB_FORM = /[ae]bilme/;

/** Inflection suffixes for comparing roots (bellek / belleği / belleğin). Longest first. */
const SUFFIXES = [
  "lerinin", "larının", "lerini", "larını", "lerine", "larına", "lerden", "lardan", "lerin", "ların",
  "lerde", "larda", "leri", "ları", "sinin", "sının", "sunun", "sünün", "inin", "ının", "unun", "ünün",
  "sini", "sını", "sunu", "sünü", "sine", "sına", "suna", "süne", "ler", "lar", "nin", "nın", "nun",
  "nün", "den", "dan", "ten", "tan", "yla", "yle", "de", "da", "te", "ta", "in", "ın", "un", "ün",
  "si", "sı", "su", "sü", "yi", "yı", "yu", "yü", "ye", "ya", "la", "le", "i", "ı", "u", "ü", "e", "a",
].sort((a, b) => b.length - a.length);
/** A stem shorter than this is not compared (dizi / dizin must stay apart). */
const ROOT_MIN = 4;
const SOFTENED: Record<string, string> = { ğ: "k", c: "ç", b: "p", d: "t" };

const lowerTr = (s: string) => String(s).trim().toLocaleLowerCase("tr");

/** The word and every stem it could have under one inflection suffix, with the final consonant
 *  hardened (belleğ → bellek). Two words share a root when these sets meet. */
function rootForms(word: string): Set<string> {
  const w = lowerTr(word);
  const forms = new Set([w]);
  for (const suffix of SUFFIXES) {
    if (!w.endsWith(suffix)) continue;
    const stem = w.slice(0, -suffix.length);
    if (stem.length < ROOT_MIN) continue;
    forms.add(stem);
    const last = stem.at(-1)!;
    if (SOFTENED[last]) forms.add(stem.slice(0, -1) + SOFTENED[last]);
  }
  return forms;
}

/** True when two terms are inflections of one word: bellek / belleği, nesne / nesneler. */
export function sameRoot(a: string, b: string): boolean {
  const fa = rootForms(a);
  for (const f of rootForms(b)) if (fa.has(f)) return true;
  return false;
}

/** A term that can be a topic: not a question/exam word, not an "ability" verb form. */
export function isTopicTerm(term: string): boolean {
  const w = lowerTr(term);
  return Boolean(w) && !TOPIC_STOP.has(w) && !VERB_FORM.test(w);
}

/** Terms in their order without question/exam words, one per root: the first (most frequent) form wins.
 *  Also cleans profiles saved before these rules existed. */
export function cleanTopicTerms(terms: string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of terms ?? []) {
    const term = String(raw).trim();
    if (!isTopicTerm(term) || out.some((t) => sameRoot(t, term))) continue;
    out.push(term);
  }
  return out;
}

/** Counts of words grouped by root: the sum, under the most frequent form (then the shorter one). */
function groupByRoot(counts: Map<string, number>): [string, number][] {
  const groups: { forms: [string, number][]; total: number }[] = [];
  for (const [word, n] of counts) {
    const group = groups.find((g) => g.forms.some(([f]) => sameRoot(f, word)));
    if (group) {
      group.forms.push([word, n]);
      group.total += n;
    } else groups.push({ forms: [[word, n]], total: n });
  }
  return groups.map((g) => {
    const [best] = [...g.forms].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]));
    return [best[0], g.total] as [string, number];
  });
}

type Parsed = { stem: string; options: number; body: string; bare?: boolean; part?: boolean };

function parseQuestions(text: string): Parsed[] {
  const questions: Parsed[] = [];
  let current: Parsed | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const numbered = raw.match(QUESTION_START);
    const part = numbered ? null : raw.match(SCORED_PART);
    if (numbered || part) {
      const text = (numbered ? numbered[2] : part![1])?.trim() ?? "";
      current = { stem: text, options: 0, body: text, bare: Boolean(numbered && !text), part: Boolean(part) };
      questions.push(current);
      continue;
    }
    if (!current) continue;
    // PDF text often keeps the choices on one line: "A) Hub    B) Router    C) Repeater    D) Switch".
    const inline = raw.match(INLINE_OPTION)?.length ?? 0;
    if (inline >= 2) current.options += inline;
    else if (OPTION_LINE.test(raw)) current.options += 1;
    else if (raw.trim()) {
      current.stem ||= raw.trim();
      current.body = `${current.body} ${raw.trim()}`.trim();
    }
  }
  // A bare number that only groups scored parts (with their shared introduction) is not a question.
  return questions
    .filter((q, i) => (q.body || q.options) && !(q.bare && questions[i + 1]?.part))
    .slice(0, EXAM_QUESTIONS_MAX);
}

function formatOf(q: { options: number; body: string }): ExamFormat {
  if (q.options >= 3) return "MULTIPLE_CHOICE";
  if (/\b(doğru|yanlış|true|false)\b/i.test(q.body)) return "TRUE_FALSE";
  if (/(hesapla|bulunuz|bulun|hesaplay|kaç|calculate|compute)/i.test(q.body)) return "CALCULATION";
  return "OPEN";
}

// Start of a word, also for Turkish letters (\b knows only ASCII).
const word = (alternatives: string) => new RegExp(`(?<!\\p{L})(?:${alternatives})`, "u");
// The first pattern that matches wins: "farkı nedir" is a comparison, not a definition.
const ASK_PATTERNS: [ExamAsk, RegExp][] = [
  ["COMPARISON", word("karşılaştır|kıyasla|farkı|farkları|farklar|fark nedir|benzerlik|compare|contrast|difference|differences|versus|vs\\.")],
  ["CALCULATION", word("hesapla|calculate|compute")],
  ["REASONING", word("neden(?!iyle)|niçin|niye|gerekçe|ne olur|why|what happens|justify")],
  ["DEFINITION", word("nedir|tanımla|tanımını|ne demek|define|what is|what are|what does .{1,60} mean")],
];
const NUMERIC_QUESTION = word("kaç|how many|how much");

export function askOf(text: string): ExamAsk | null {
  // Turkish lower-casing turns an English "I" into "ı", so both forms are tried.
  const forms = [text.toLocaleLowerCase("tr"), text.toLowerCase()];
  const has = (re: RegExp) => forms.some((f) => re.test(f));
  // "Kaç" alone also counts kinds ("kaç tür vardır"): a calculation needs numbers to work with.
  const numeric = /\d/.test(text) && has(NUMERIC_QUESTION);
  for (const [ask, re] of ASK_PATTERNS) {
    if (has(re) || (ask === "CALCULATION" && numeric)) return ask;
  }
  return null;
}

export function buildExamProfile(text: string): ExamProfile {
  const clean = String(text || "").slice(0, EXAM_TEXT_MAX);
  const questions = parseQuestions(clean);
  if (!questions.length) {
    throw new Error("NO_NUMBERED_QUESTIONS");
  }
  const formats: Record<ExamFormat, number> = { MULTIPLE_CHOICE: 0, TRUE_FALSE: 0, CALCULATION: 0, OPEN: 0 };
  const counts = new Map<string, number>();
  let stemChars = 0;
  const asks: Record<ExamAsk, number> = { REASONING: 0, COMPARISON: 0, CALCULATION: 0, DEFINITION: 0 };
  for (const q of questions) {
    const ask = askOf(q.body);
    if (ask) asks[ask] += 1;
    formats[formatOf(q)] += 1;
    stemChars += q.stem.length;
    for (const word of q.body.toLocaleLowerCase("tr").match(/\p{L}{5,}/gu) ?? []) {
      if (isTopicTerm(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  const topic_terms = groupByRoot(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([word]) => word);
  return {
    question_count: questions.length,
    formats,
    asks,
    calculation_share: Number((formats.CALCULATION / questions.length).toFixed(2)),
    average_stem_chars: Math.round(stemChars / questions.length),
    sample_stems: questions.slice(0, 2).map((q) => q.stem.slice(0, 160)),
    topic_terms,
  };
}

/** At most this many past exams are combined into one new exam. */
export const EXAM_STYLES_MAX = 5;
/** Topic terms kept from several exams (examTopics takes at most 12 anyway). */
export const MERGED_TERMS_MAX = 12;
/** Sample stems are shortened to this when several exams are combined, so each exam keeps one. */
export const MERGED_STEM_CHARS = 120;
export const EXAM_HINT_MAX = 1200;
const HINT_GUARD = "Olgular ve doğru cevap yalnızca verilen kaynak alıntısından gelsin.";
const FORMATS: ExamFormat[] = ["MULTIPLE_CHOICE", "TRUE_FALSE", "CALCULATION", "OPEN"];

/** Several saved profiles as one. `term_exams` tells in how many of the exams each topic term
 *  (lower-cased) appears; groundTopics uses it to keep terms shared by the exams first. */
export type MergedExamProfile = ExamProfile & { exam_count: number; term_exams: Record<string, number> };

const termKey = (t: string) => String(t).trim().toLocaleLowerCase("tr");

/**
 * Combines past-exam profiles. Pure and deterministic.
 * - formats are summed, so the kind mix is weighted by each exam's question count;
 * - average stem length is weighted by question count;
 * - topic terms lose question/exam words, count once per root (bellek / belleği), and are ordered by
 *   how many exams contain them, then by their rank inside those exams;
 * - sample stems are taken in turn, so every exam contributes at least one.
 * A single profile comes back with only its terms cleaned (a new profile is already clean: unchanged).
 */
export function mergeExamProfiles(profiles: ExamProfile[]): MergedExamProfile {
  if (!profiles.length) throw new Error("NO_PROFILES");
  // Terms of every exam, cleaned (question/exam words out, one per root), grouped by root across exams.
  // The first form seen names the group: the most frequent one of the earliest exam that has it.
  const groups: { term: string; forms: string[]; exams: number; score: number }[] = [];
  for (const p of profiles)
    cleanTopicTerms(p.topic_terms).forEach((term, i) => {
      let group = groups.find((g) => g.forms.some((f) => sameRoot(f, term)));
      if (!group) groups.push((group = { term, forms: [], exams: 0, score: 0 }));
      group.forms.push(term);
      group.exams += 1;
      group.score += Math.max(1, 8 - i); // earlier in an exam's list = more frequent in that exam
    });
  const term_exams = Object.fromEntries(groups.map((g) => [termKey(g.term), g.exams]));
  if (profiles.length === 1)
    return { ...profiles[0], topic_terms: groups.map((g) => g.term), exam_count: 1, term_exams };

  const formats: Record<ExamFormat, number> = { MULTIPLE_CHOICE: 0, TRUE_FALSE: 0, CALCULATION: 0, OPEN: 0 };
  let questions = 0;
  let stemChars = 0;
  for (const p of profiles) {
    for (const f of FORMATS) formats[f] += p.formats?.[f] ?? 0;
    questions += p.question_count ?? 0;
    stemChars += (p.average_stem_chars ?? 0) * (p.question_count ?? 0);
  }

  const topic_terms = [...groups]
    .sort((a, b) => b.exams - a.exams || b.score - a.score || termKey(a.term).localeCompare(termKey(b.term), "tr"))
    .slice(0, MERGED_TERMS_MAX)
    .map((g) => g.term);

  const sample_stems: string[] = [];
  const rounds = Math.max(...profiles.map((p) => p.sample_stems?.length ?? 0));
  for (let r = 0; r < rounds; r++)
    for (const p of profiles) {
      const stem = p.sample_stems?.[r]?.trim().slice(0, MERGED_STEM_CHARS);
      if (stem && !sample_stems.includes(stem)) sample_stems.push(stem);
    }

  // Only when every selected exam was counted; a partial sum would misstate the share.
  const asks = profiles.every((p) => p.asks)
    ? (Object.fromEntries(EXAM_ASKS.map((a) => [a, profiles.reduce((n, p) => n + (p.asks![a] ?? 0), 0)])) as Record<ExamAsk, number>)
    : undefined;

  return {
    question_count: questions,
    formats,
    ...(asks ? { asks } : {}),
    calculation_share: questions ? Number((formats.CALCULATION / questions).toFixed(2)) : 0,
    average_stem_chars: questions ? Math.round(stemChars / questions) : 0,
    sample_stems,
    topic_terms,
    exam_count: profiles.length,
    term_exams,
  };
}

const ASK_NAMES: Record<ExamAsk, string> = {
  REASONING: "gerekçe", COMPARISON: "karşılaştırma", CALCULATION: "hesap", DEFINITION: "tanım",
};

function askHint(asks: ExamProfile["asks"]): string {
  const parts = EXAM_ASKS.filter((a) => asks?.[a]).map((a) => `${ASK_NAMES[a]} ${asks![a]}`);
  return parts.length ? `Sorularda istenen: ${parts.join(", ")}.` : "";
}

/** Server-built guidance for the question writer. It shapes phrasing and format only; facts still
 *  come from the cited course source. Bounded so a large exam cannot dominate the prompt: sample
 *  stems are dropped from the end until it fits, and the source rule at the end is never cut. */
export function examStyleHint(profile: ExamProfile & { exam_count?: number }): string {
  const f = profile.formats;
  const exams = profile.exam_count ?? 1;
  const terms = profile.topic_terms ?? [];
  const stems = profile.sample_stems ?? [];
  const fixed = [
    exams > 1
      ? `Sınav stili (yalnız üslup ve biçim için): ${exams} geçmiş sınav, toplam ${profile.question_count} soru;`
      : `Sınav stili (yalnız üslup ve biçim için): ${profile.question_count} soru;`,
    `çoktan seçmeli ${f.MULTIPLE_CHOICE}, doğru/yanlış ${f.TRUE_FALSE}, hesaplama ${f.CALCULATION}, açık uçlu ${f.OPEN};`,
    `ortalama soru uzunluğu yaklaşık ${profile.average_stem_chars} karakter.`,
    askHint(profile.asks),
    terms.length ? `Sık geçen terimler: ${terms.join(", ")}.` : "",
  ].filter(Boolean);
  for (let k = stems.length; k >= 0; k--) {
    const sample = k ? `Örnek soru kalıpları: ${stems.slice(0, k).map((s) => `“${s}”`).join(" ")}.` : "";
    const hint = [...fixed, sample, HINT_GUARD].filter(Boolean).join(" ");
    if (hint.length <= EXAM_HINT_MAX) return hint;
  }
  return fixed.join(" ").slice(0, EXAM_HINT_MAX - HINT_GUARD.length - 1) + " " + HINT_GUARD;
}
