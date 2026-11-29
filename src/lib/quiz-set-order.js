/** Order of a quiz set's questions as the student moves through it.
 *
 * While a set is written in the background the server lists the questions made so far, in the order
 * they were made; when it finishes it lists them by slot. Moving by index over a list that reorders
 * showed one question twice and skipped another (E2E O7). The order here never changes: questions keep
 * the place they had when first seen, new ones are appended. */
export function orderSetQuestions(seenIds, questions) {
  const available = (questions ?? []).filter((q) => q.available);
  const byId = new Map(available.map((q) => [q.id, q]));
  const ids = seenIds.filter((id) => byId.has(id));
  for (const q of available) if (!ids.includes(q.id)) ids.push(q.id);
  return { ids, questions: ids.map((id) => byId.get(id)) };
}
