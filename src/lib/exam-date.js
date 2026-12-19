// Sınav tarihi YYYY-MM-DD olarak gelir (saat dilimi yok); yerel tarihle karşılaştırılır.
export const todayKey = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

export const isUpcoming = (examDate, now = new Date()) => Boolean(examDate) && examDate >= todayKey(now)

/** "2026-12-24" -> "24 Ara" */
export function examDateLabel(examDate) {
  if (!examDate) return ''
  const [y, m, d] = examDate.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }).replace('.', '')
}

/** Aktif dersleri yaklaşan sınavı olanlar (en yakın tarih önce) ve diğerleri diye ayırır. */
export function splitUpcoming(courses, now = new Date()) {
  const upcoming = courses
    .filter((c) => isUpcoming(c.exam_date, now))
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date))
  const ids = new Set(upcoming.map((c) => c.id))
  return { upcoming, others: courses.filter((c) => !ids.has(c.id)) }
}
