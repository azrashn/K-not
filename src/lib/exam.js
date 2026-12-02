// Exam builder helpers. The server decides what is a valid exam; these only describe and bound input.
export const EXAM_MAX_QUESTIONS = 20
export const EXAM_TEXT_LIMIT = 20000
export const EXAM_FILE_LIMIT = 5 * 1024 * 1024

export const KIND_LABELS = {
  MULTIPLE_CHOICE: 'Çoktan seçmeli',
  TRUE_FALSE: 'Doğru / yanlış',
  CLOZE: 'Boşluk doldurma',
  MATCHING: 'Eşleştirme',
  SHORT_ANSWER: 'Kısa yanıt',
  OPEN: 'Açık uçlu',
}

const STATUS_TEXT = {
  GENERATING: 'Hazırlanıyor',
  READY: 'Hazır',
  PARTIAL: 'Kısmen hazır',
  FAILED: 'Hazırlanamadı',
}

export function examStatusText(exam) {
  if (!exam) return ''
  const base = STATUS_TEXT[exam.status] || exam.status
  return `${base} · ${exam.produced}/${exam.requested} soru`
}

/** One topic per line or comma separated; trims, drops blanks and duplicates, at most 12. */
export function topicsFromText(text) {
  const seen = new Set()
  const out = []
  for (const part of String(text || '').split(/[\n,;]+/)) {
    const topic = part.trim().slice(0, 200)
    const key = topic.toLocaleLowerCase('tr')
    if (topic && !seen.has(key)) { seen.add(key); out.push(topic) }
  }
  return out.slice(0, 12)
}

/** At most this many past exams are combined into one new exam (the server enforces the same). */
export const EXAM_STYLES_MAX = 5

/** Suggested size of the new exam: the average question count of the selected past exams, 1..20. */
export function averageExamCount(profiles) {
  const list = (profiles || []).filter(Boolean)
  if (!list.length) return null
  const total = list.reduce((sum, p) => sum + (Number(p.question_count) || 0), 0)
  return Math.max(1, Math.min(EXAM_MAX_QUESTIONS, Math.round(total / list.length)))
}

export function examFormProblem({ styleIds, count, hasStyleTopics, topics }) {
  if (!styleIds?.length) return 'En az bir geçmiş sınav seçin ya da yeni bir sınav ekleyin.'
  if (styleIds.length > EXAM_STYLES_MAX) return `En fazla ${EXAM_STYLES_MAX} geçmiş sınav seçilebilir.`
  const n = Number(count)
  if (!Number.isInteger(n) || n < 1 || n > EXAM_MAX_QUESTIONS) return `Soru sayısı 1 ile ${EXAM_MAX_QUESTIONS} arasında olmalı.`
  if (!topics.length && !hasStyleTopics) return 'Seçilen sınavlarda yeterli terim yok; en az bir konu yazın.'
  return ''
}

export function fileProblem(file) {
  if (!file) return 'Bir dosya seçin.'
  if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) return 'Yalnızca PDF, DOCX veya TXT yüklenebilir.'
  if (file.size > EXAM_FILE_LIMIT) return 'Dosya en fazla 5 MB olabilir.'
  if (file.size === 0) return 'Dosya boş.'
  return ''
}

export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E']

// The paper groups its questions by kind, as a teacher's exam does: one section per kind, each with
// its own instruction. Points are left blank for the teacher to fill in; nothing is scored here.
export const SECTION_ORDER = ['MULTIPLE_CHOICE', 'TRUE_FALSE', 'CLOZE', 'MATCHING', 'SHORT_ANSWER', 'OPEN']
export const SECTION_RULES = {
  MULTIPLE_CHOICE: ['Çoktan seçmeli', 'Her soruda yalnız bir doğru şık vardır; doğru şıkkı işaretleyin.'],
  TRUE_FALSE: ['Doğru / yanlış', 'İfadenin doğru mu yanlış mı olduğunu işaretleyin.'],
  CLOZE: ['Boşluk doldurma', 'Boşluğa gelmesi gereken kavramı yazın.'],
  MATCHING: ['Eşleştirme', 'Her terimi doğru açıklamayla eşleştirin.'],
  SHORT_ANSWER: ['Hesaplama / kısa yanıt', 'Sonucu işlem adımlarıyla birlikte yazın.'],
  OPEN: ['Açık uçlu', 'Cevabınızı kendi cümlelerinizle, kısa ve açık yazın.'],
}

/** Questions as sections in paper order (kinds in SECTION_ORDER, each kept in its own order). Questions
 *  whose source is gone have no kind: they close the paper in a section of their own. */
export function examSections(questions) {
  const list = questions || []
  const sections = SECTION_ORDER.map((kind) => ({ kind, items: list.filter((q) => q.available !== false && q.kind === kind) }))
    .filter((s) => s.items.length)
  const known = new Set(SECTION_ORDER)
  const other = list.filter((q) => q.available === false || !known.has(q.kind))
  if (other.length) sections.push({ kind: 'OTHER', items: other })
  return sections
}
