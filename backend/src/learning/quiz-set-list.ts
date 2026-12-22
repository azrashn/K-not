/** The student's practice sets as a list, and where each one stands. Pure. */
import { MIXED_TITLE } from "./generation/quiz-builder";

export type SetItem = { quiz_id: string; kind: string; topic: string; restarted_at?: string };
export type LastAttempt = { outcome: string; createdAt: Date } | undefined;

/** The latest answer counts only if it was given after the set was last started again. */
export function answeredSince(item: SetItem, last: LastAttempt): boolean {
  return Boolean(last && (!item.restarted_at || last.createdAt.getTime() > Date.parse(item.restarted_at)));
}

/** "Karışık soru seti 1", "türev soru seti 2": numbered in the order they were made. */
export function setName(title: string, index: number): string {
  return `${title === MIXED_TITLE ? "Karışık" : title} soru seti ${index + 1}`;
}

/** Rows oldest first. Deleted questions drop out; a finished set with none left is not listed. */
export function quizSetList(
  rows: { id: string; title: string; status: string; requested: number; createdAt: Date; items: unknown }[],
  attempts: Map<string, LastAttempt>,
) {
  return rows
    .map((row, index) => {
      const items = (row.items as SetItem[]).filter((i) => attempts.has(i.quiz_id));
      const done = items.filter((i) => answeredSince(i, attempts.get(i.quiz_id)));
      return {
        id: row.id,
        name: setName(row.title, index),
        status: row.status,
        requested: row.requested,
        total: items.length,
        answered: done.length,
        correct: done.filter((i) => attempts.get(i.quiz_id)!.outcome === "CORRECT").length,
        quiz_ids: items.map((i) => i.quiz_id),
        created_at: row.createdAt,
      };
    })
    .filter((s) => s.total > 0 || s.status === "GENERATING")
    .reverse();
}
