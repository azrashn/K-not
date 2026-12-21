// Sayfa/slayt görüntüleri bu sekmede saklanır: bir kez gelen sayfa yeniden beklenmez.
import { api } from '../api/endpoints'

const MAX = 200
const pages = new Map()
const keyOf = (courseId, material, page) => `${courseId}/${material.id}/${material.version}/${page}`

export const cachedPage = (courseId, material, page) => pages.get(keyOf(courseId, material, page))

export async function loadPage(courseId, material, page, signal) {
  const blob = await api.knowledgeVisual(courseId, material.id, page, signal)
  // Sürümü bilinmeyen materyal saklanmaz: eski görüntü gösterilmesin.
  if (material.version) {
    pages.set(keyOf(courseId, material, page), blob)
    if (pages.size > MAX) pages.delete(pages.keys().next().value)
  }
  return blob
}

/** Açık sayfadan sonrakiler, sonra öncekiler; aynı anda tek istek. Hata olursa sessizce durur. */
export async function preloadPages(courseId, material, count, from, signal) {
  if (!material.version) return
  const order = []
  for (let p = from + 1; p <= count; p++) order.push(p)
  for (let p = from - 1; p >= 1; p--) order.push(p)
  for (const page of order.slice(0, MAX)) {
    if (signal.aborted) return
    if (cachedPage(courseId, material, page)) continue
    try {
      await loadPage(courseId, material, page, signal)
    } catch {
      return
    }
  }
}
