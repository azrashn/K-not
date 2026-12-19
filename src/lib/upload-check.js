import { mb } from './limits'

// Yükleme alanının kabul ettiği türler. Desteklenmeyen ya da sınırı aşan dosya sunucuya hiç gönderilmez.
const KINDS = {
  document: ['pdf', 'pptx', 'docx', 'txt'],
  video: ['mp4', 'webm'],
}

export const extensionOf = (name) => (/\.([^.]+)$/.exec(name || '')?.[1] || '').toLowerCase()

/** Sunucunun uyguladığı sınır: önce tür başına sınır (`by_type`), yoksa genel alanlar. */
export function limitFor(ext, limits) {
  if (limits?.by_type?.[ext]) return limits.by_type[ext]
  if (ext === 'pdf') return limits.document_bytes
  if (ext === 'mp4' || ext === 'webm') return limits.video_bytes
  return limits.study_file_bytes
}

export function sizeHint(mode, limits) {
  if (mode === 'video') return `MP4 / WebM · en fazla ${mb(limitFor('mp4', limits))}`
  return `PDF en fazla ${mb(limitFor('pdf', limits))} · PPTX, Word ve TXT en fazla ${mb(limitFor('pptx', limits))}`
}

/** Dosya gönderilebilirse null, gönderilemezse nedenini söyleyen Türkçe mesaj. */
export function uploadProblem(file, mode, limits) {
  const ext = extensionOf(file?.name)
  const allowed = KINDS[mode] || KINDS.document
  if (!allowed.includes(ext)) {
    const list = allowed.map((e) => e.toUpperCase()).join(', ').replace(/, ([^,]+)$/, ' ya da $1')
    return `“${file.name}” yüklenmedi: bu dosya türü desteklenmiyor. ${list} yükleyebilirsin.`
  }
  if (!file.size) return `“${file.name}” yüklenmedi: dosya boş.`
  const max = limitFor(ext, limits)
  if (file.size > max)
    return `“${file.name}” yüklenmedi: ${mb(file.size)}, ${ext.toUpperCase()} için sınır ${mb(max)}.`
  return null
}

export const isFailed = (m) => ['FAILED', 'failed'].includes(m?.status)
