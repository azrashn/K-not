// Sınav puanı. Kâğıtta toplam 100 puan, soru türüne göre dağıtılır; öğretmen değiştirebilir.
// Seçmeli sorular cevap anahtarıyla puanlanır. Yazılı cevaplar kaynak cümlelerine (parçalara) bölünüp
// kelime örtüşmesine bakılır: bu yalnızca bir öneridir, öğrenci düzeltebilir.
const WEIGHT = { MULTIPLE_CHOICE: 2, TRUE_FALSE: 1, CLOZE: 2, MATCHING: 3, SHORT_ANSWER: 3, OPEN: 5 }

/** Whole points per question id, adding up to `total`. */
export function defaultPoints(questions, total = 100) {
  const list = (questions || []).filter((q) => q.available !== false)
  const sum = list.reduce((n, q) => n + (WEIGHT[q.kind] || 2), 0)
  if (!sum) return {}
  const raw = list.map((q) => ({ id: q.id, value: ((WEIGHT[q.kind] || 2) * total) / sum }))
  const points = Object.fromEntries(raw.map((r) => [r.id, Math.floor(r.value)]))
  let left = total - Object.values(points).reduce((a, b) => a + b, 0)
  for (const r of [...raw].sort((a, b) => (b.value % 1) - (a.value % 1))) {
    if (left <= 0) break
    points[r.id] += 1
    left -= 1
  }
  return points
}

// Turkish adds endings to words, so the first five letters are compared.
const stems = (text) =>
  new Set(String(text || '').toLocaleLowerCase('tr').match(/[\p{L}\p{N}]+/gu)?.filter((w) => w.length > 3 || /\d/.test(w)).map((w) => w.slice(0, 5)) || [])

/** Share of one source sentence's words that the answer also uses (0..1). */
export function overlap(sentence, answer) {
  const wanted = [...stems(sentence)]
  if (!wanted.length) return 0
  const said = stems(answer)
  return wanted.filter((w) => said.has(w)).length / wanted.length
}

const SAID = 0.5

/** { earned, suggested } for one answered question. `suggested` = estimated from the text, not from a key. */
export function scoreAnswer(result, answer, max) {
  if (!result) return { earned: 0, suggested: false }
  if (result.score === 1) return { earned: max, suggested: false }
  if (result.score === 0) return { earned: 0, suggested: false }
  const parts = result.key_points?.length
    ? result.key_points.map((p) => ({ text: p.text, weight: p.main ? 2 : 1 }))
    : result.expected ? [{ text: result.expected, weight: 1 }] : []
  const whole = parts.reduce((n, p) => n + p.weight, 0)
  if (!whole) return { earned: 0, suggested: true }
  const got = parts.reduce((n, p) => n + (overlap(p.text, answer) >= SAID ? p.weight : 0), 0)
  return { earned: Math.round((max * got) / whole), suggested: true }
}
