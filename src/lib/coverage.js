// Kapsam haritası yardımcıları: yalnızca kayıtlı sayıları biçimler. Tahmin ya da puan üretmez.
import { userScopedKey } from '../api/session'

/** [1,2,3,5,9,10] -> [[1,3],[5,5],[9,10]] (ardışık sayfalar aralık olur). */
export function pageRanges(pages) {
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  const out = []
  for (const p of sorted) {
    const last = out[out.length - 1]
    if (last && p === last[1] + 1) last[1] = p
    else out.push([p, p])
  }
  return out
}

/** [[4,4],[9,12]] -> "4, 9–12" */
export const rangesText = (ranges) => ranges.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ')

/** Öğrencinin girdiği sınav tarihi (HomeDashboard ile aynı anahtar); yoksa null. */
export function readExamDate() {
  try {
    const e = JSON.parse(localStorage.getItem(userScopedKey('knot-exam')) || 'null')
    return e && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e : null
  } catch {
    return null
  }
}

const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** Bugünden sınav gününe kalan gün (geçmişse negatif). */
export const daysUntil = (dateText, now = new Date()) =>
  Math.round((day(new Date(dateText + 'T00:00:00')) - day(now)) / 86400000)

export function pageLabel(p) {
  if (p.asked && p.practiced) return `Sayfa ${p.page}: soruldu, alıştırmada çıktı`
  if (p.asked) return `Sayfa ${p.page}: soruldu`
  if (p.practiced) return `Sayfa ${p.page}: alıştırmada çıktı`
  return `Sayfa ${p.page}: dokunulmadı`
}
export const pageMark = (p) => (p.asked && p.practiced ? 'SA' : p.asked ? 'S' : p.practiced ? 'A' : '')

const LATEX = /left|right|begin|end(matrix|array)|frac|subset|infty|cdot|mathbb|\\/i
/** PDF'ten gelen başlık okunur mu? Bozuk metin (LaTeX artığı, harf harf ayrılmış, uzun yapışık) elenir. */
export function cleanTitle(raw) {
  const t = String(raw || '').replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g, '$1 $2').replace(/\s+/g, ' ').trim()
  if (t.length < 4 || t.length > 60) return ''
  const words = t.split(' ')
  if (words.some((w) => w.length > 22) || LATEX.test(t)) return ''
  if (words.length > 7 || /[…:;]|\. |\.$| are | is /i.test(t)) return ''
  if (/(^| )\p{L}( \p{L}){2,}( |$)/u.test(t)) return ''
  if (!/\p{L}{3}/u.test(t) || /\d{3,}/.test(t)) return ''
  return t
}

/** Temiz başlıklı, ardışık ve aynı adlı sayfalar tek konu olur; okunmayan başlıklar gösterilmez. */
export function topicBranches(pages) {
  const out = []
  for (const p of pages) {
    const title = cleanTitle(p.title)
    if (!title) continue
    const last = out[out.length - 1]
    if (last && last.title === title) last.pages.push(p)
    else out.push({ title, pages: [p] })
  }
  return out
}
