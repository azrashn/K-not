// Çubukta ve listede gösterilen izlenen aralıklar. Kayıt değişmez: yalnızca saniyelik kopukluklar
// birleştirilir ve birkaç saniyelik kırıntılar gösterilmez.
export const JOIN_MS = 2000
export const SHORTEST_MS = 5000

export function shownRanges(intervals = []) {
  const joined = []
  for (const { start_ms, end_ms } of [...intervals].sort((a, b) => a.start_ms - b.start_ms)) {
    const last = joined[joined.length - 1]
    if (last && start_ms - last.end_ms <= JOIN_MS) last.end_ms = Math.max(last.end_ms, end_ms)
    else joined.push({ start_ms, end_ms })
  }
  return joined.filter((r) => r.end_ms - r.start_ms >= SHORTEST_MS)
}
