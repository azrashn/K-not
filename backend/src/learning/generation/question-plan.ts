/** Question plan: which kind each question is and which source part it is written from.
 *
 *  Questions go to topics in turn. Every part is used once before any part is used a second time. A part
 *  carries its capacity first; only when the request needs more, a long part carries further questions, one
 *  for every two of its sentences (each question still rests on a sentence of its own: the repeat guard
 *  refuses a used one). When even that is not enough, the plan is smaller and says so. */
import { ApiError } from "../../common/errors";
import { planExamItems, type QuestionKind } from "../exam-plan";
import type { ExamProfile } from "../exam-style";
import type { SourcePart } from "./source-pool";
import { partLabel, type PlannedTopic } from "./topic-planner";

export type PlanItem = { kind: QuestionKind | "CLOZE" | "MATCHING"; variant?: "CALCULATION" };
export type PlannedSlot = { slot: number; kind: PlanItem["kind"]; variant?: "CALCULATION"; topic: string; part: SourcePart };
export type QuestionPlan = {
  slots: PlannedSlot[];
  requested: number;
  /** Set when fewer questions are planned than requested. */
  note: string | null;
  /** Topic/part pairs with capacity left after the plan, in the order a retry should use them. */
  spare: { topic: string; part: SourcePart }[];
};

export const QUIZ_COUNT_MIN = 1;
export const QUIZ_COUNT_MAX = 15;
export const QUIZ_KINDS = ["MULTIPLE_CHOICE", "TRUE_FALSE", "CLOZE", "SHORT_ANSWER", "OPEN", "MATCHING"] as const;
/** A matching question takes four sentences: it needs a part with room for two questions, and uses all of it. */
export const MATCHING_MIN_SENTENCES = 6;
/** The most questions one part is asked for when the other parts cannot make up the requested number. */
export const DEEP_PART_MAX = 6;
const deepCapacity = (p: SourcePart) =>
  p.sentences >= 8 ? Math.min(DEEP_PART_MAX, Math.floor(p.sentences / 2)) : p.capacity;
export type QuizKindChoice = (typeof QUIZ_KINDS)[number] | "MIXED";
/** "Karışık": the kinds in turn, starting with the quickest to answer. */
export const MIXED_ORDER: PlanItem["kind"][] = ["MULTIPLE_CHOICE", "TRUE_FALSE", "SHORT_ANSWER", "OPEN", "CLOZE"];

/** The quiz's questions: one kind, or the kinds in turn for "MIXED". */
export function quizItems(kind: QuizKindChoice, count: number): PlanItem[] {
  if (!Number.isInteger(count) || count < QUIZ_COUNT_MIN || count > QUIZ_COUNT_MAX)
    throw new ApiError("VALIDATION_ERROR", `Soru sayısı ${QUIZ_COUNT_MIN} ile ${QUIZ_COUNT_MAX} arasında olmalı.`);
  if (kind !== "MIXED" && !QUIZ_KINDS.includes(kind)) throw new ApiError("VALIDATION_ERROR", "Bilinmeyen soru türü.");
  return Array.from({ length: count }, (_, i) => ({ kind: kind === "MIXED" ? MIXED_ORDER[i % MIXED_ORDER.length] : kind }));
}

/** The exam's questions: the selected past exams' mix of kinds (a calculation stays a calculation). */
export function examItems(profile: ExamProfile, count: number): PlanItem[] {
  return planExamItems(profile, count);
}

// A lone year (1995) is a date, not data to compute with: the ai-service rule (quiz_engine._YEAR).
const YEAR = /(?<![\d.,])(?:19|20)\d{2}(?![\d.,])/g;
const hasNumbers = (text: string) => /\d/.test(text.replace(YEAR, " "));

/** "Kaynaklar yaklaşık N soruya yetiyor; M soru istendi." (for a quiz topic: "Bu konu için …"). */
export function capacityNote(planned: number, requested: number, forTopic = false): string | null {
  if (planned >= requested) return null;
  return `${forTopic ? "Bu konu için kaynaklar" : "Kaynaklar"} yaklaşık ${planned} soruya yetiyor; ${requested} soru istendi.`;
}

/** "Bu konu için kaynaklar yaklaşık 4 soruya yetiyor; kalan 2 soru dersin diğer bölümlerinden soruluyor." */
export function completedNote(inTopic: number, outside: number, missing: number): string {
  const note = `Bu konu için kaynaklar yaklaşık ${inTopic} soruya yetiyor; kalan ${outside} soru dersin diğer bölümlerinden soruluyor.`;
  return missing > 0 ? `${note} Yine de ${missing} soru için yeterli kaynak yok.` : note;
}

/**
 * Assigns each item a topic and a part. Round 1 uses only parts not used yet, round 2 a part's second
 * question (capacity 2), later rounds the further questions of long parts; within a round topics are tried in
 * turn after the last one used. A calculation
 * prefers a part with a number (the ai-service turns it into a short answer otherwise).
 *
 * `extra`: parts outside a quiz topic, nearest first. They take the questions the topic's own parts cannot
 * carry, each under its own label (never the topic's), and the note says how many. An exam passes none.
 */
export function planQuestions(items: PlanItem[], topics: PlannedTopic[], forTopic = false, extra: SourcePart[] = []): QuestionPlan {
  const used = new Map<string, number>();
  const free = (p: SourcePart, round: number) =>
    (used.get(p.key) ?? 0) < Math.min(round, round <= 2 ? p.capacity : deepCapacity(p));
  const rounds = Array.from({ length: DEEP_PART_MAX }, (_, i) => i + 1);
  const slots: PlannedSlot[] = [];
  let cursor = 0;

  const pick = (item: PlanItem): { t: number; part: SourcePart } | null => {
    const tries = item.variant === "CALCULATION" ? [(p: SourcePart) => hasNumbers(p.text), () => true]
      : item.kind === "MATCHING" ? [(p: SourcePart) => p.sentences >= MATCHING_MIN_SENTENCES && !used.has(p.key)]
      : [() => true];
    for (const fits of tries)
      for (const round of rounds)
        for (let i = 0; i < topics.length; i++) {
          const t = (cursor + i) % topics.length;
          const part = topics[t].parts.find((p) => free(p, round) && fits(p));
          if (part) return { t, part };
        }
    return null;
  };

  const pickExtra = (item: PlanItem): SourcePart | null => {
    const fits = item.kind === "MATCHING"
      ? (p: SourcePart) => p.sentences >= MATCHING_MIN_SENTENCES && !used.has(p.key)
      : () => true;
    for (const round of rounds) {
      const part = extra.find((p) => free(p, round) && fits(p));
      if (part) return part;
    }
    return null;
  };

  let outside = 0;
  for (const item of items) {
    const found = pick(item);
    const part = found?.part ?? pickExtra(item);
    if (!part) break; // nothing left: every later item would fail the same way
    used.set(part.key, item.kind === "MATCHING" ? part.capacity : (used.get(part.key) ?? 0) + 1);
    if (found) cursor = found.t + 1;
    else outside += 1;
    slots.push({ slot: slots.length, kind: item.kind, ...(item.variant ? { variant: item.variant } : {}),
      topic: found ? topics[found.t].label : partLabel(part.text), part });
  }

  const spare: QuestionPlan["spare"] = [];
  const seen = new Set<string>();
  for (const round of [1, 2])
    for (const topic of topics)
      for (const part of topic.parts)
        if (!seen.has(part.key) && free(part, round)) {
          seen.add(part.key);
          spare.push({ topic: topic.label, part });
        }
  // Retries may leave the topic only when the plan already had to (the note then says so).
  if (outside)
    for (const part of extra)
      if (!seen.has(part.key) && free(part, 1)) spare.push({ topic: partLabel(part.text), part });
  const note = outside
    ? completedNote(slots.length - outside, outside, items.length - slots.length)
    : capacityNote(slots.length, items.length, forTopic);
  return { slots, requested: items.length, note, spare };
}
