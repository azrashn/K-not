// Anlatımlı ders videosu için saf yardımcılar (arayüz bunlarla metin ve veri kurar).
// Dürüst kanıt: yüzde ya da tahmini süre yok; yalnızca sunucunun bildirdiği adım sayısı gösterilir.

export const MAX_PAGES = 3

export const STAGES = [
  { id: 'script', label: 'Anlatım yazılıyor' },
  { id: 'verify', label: 'Kaynakla doğrulanıyor' },
  { id: 'audio', label: 'Ses' },
  { id: 'video', label: 'Video' },
]

export const NOTE_ALWAYS = 'Bu anlatım ders materyalinden üretildi; her cümle kaynakla denetlendi.'
export const REASON_TEXT = {
  DISABLED: 'Anlatımlı video bu kurulumda kapalı.',
  URL_SECRET_MISSING: 'Anlatımlı video için sunucu ayarı eksik.',
  AI_SERVICE_UNREACHABLE: 'Video servisine ulaşılamadı.',
  FFMPEG_MISSING: 'Video aracı (ffmpeg) kurulu değil.',
  POPPLER_MISSING: 'Sayfa aracı (Poppler) kurulu değil.',
  PIPER_MISSING: 'Ses motoru (Piper) kurulu değil.',
  TTS_NOT_CONFIGURED: 'Ses motoru ayarlanmamış.',
  VOICE_MISSING: 'Ses dosyası bulunamadı.',
  EXTERNAL_NOT_APPROVED: 'Dış ses servisi için harcama onayı verilmemiş.',
  GEMINI_KEY_MISSING: 'Dış ses servisi anahtarı ayarlı değil.',
  TTS_PROVIDER_UNKNOWN: 'Ses sağlayıcısı tanınmıyor.',
  MODEL_MISSING: 'Anlatımı yazan yerel model ayarlı değil.',
}

/** Why the button is off, in one short sentence (null when it is on). */
export function unavailableText(status) {
  if (!status || status.available) return null
  const first = (status.reasons || [])[0]
  return REASON_TEXT[first] || 'Anlatımlı video şu anda kullanılamıyor.'
}

/** "2/4 · Ses" — the server's own step counter, nothing estimated. */
export function progressText(job) {
  if (!job) return ''
  if (job.status === 'QUEUED') return 'Sırada bekliyor'
  const step = Math.min(Math.max(job.step || 1, 1), job.steps || STAGES.length)
  return `${step}/${job.steps || STAGES.length} · ${STAGES[step - 1]?.label ?? ''}`
}

export function droppedNote(n) {
  return n > 0 ? `${n} cümle kaynakla doğrulanamadığı için çıkarıldı.` : null
}

export function clock(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** Chapters worth listing: page scenes only (the intro and closing cards have no source page). */
export function pageChapters(chapters) {
  return (chapters || []).filter((c) => c.kind === 'page' && c.materialId && c.page)
}

/** The chapter playing at `ms` (the last one that has started), or -1. */
export function activeChapter(chapters, ms) {
  let found = -1
  chapters.forEach((c, i) => { if (ms >= c.startMs && ms < c.endMs) found = i })
  return found
}

/**
 * Up to three distinct PDF/PPTX pages an answer stands on, in the order of its evidence.
 * Evidence of videos, notes or unknown places is skipped: the lesson video narrates pages only.
 */
export function pagesFromEvidence(evidence, materials = []) {
  const kinds = new Map(materials.map((m) => [m.id, m.kind]))
  const out = []
  const seen = new Set()
  for (const e of evidence || []) {
    const loc = e?.location
    const page = loc?.kind === 'page' ? loc.page : loc?.kind === 'slide' ? loc.slide : null
    if (!e?.material_id || !Number.isInteger(page) || page < 1) continue
    if (kinds.size && !['PDF', 'PPTX'].includes(kinds.get(e.material_id))) continue
    const key = `${e.material_id}:${page}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ material_id: e.material_id, page })
    if (out.length === MAX_PAGES) break
  }
  return out
}

/** The place a chapter opens in the source viewer. */
export function chapterLocation(chapter, material) {
  return material?.kind === 'PPTX' ? { kind: 'slide', slide: chapter.page } : { kind: 'page', page: chapter.page }
}
