import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

// ─── Hash router ────────────────────────────────────────────────────────────
// Ders kabuğunun sekmeleri: #/dersler/:id/<sekme>. Varsayılan sekme: Çalış.
export const COURSE_TABS = ['calis', 'materyaller', 'alistirma', 'sinav', 'kontrol', 'ilerleme']
export const DEFAULT_TAB = 'calis'
// Eski alt rotalar silinmez, yeni sekmeye yönlenir.
const TAB_ALIAS = {
  ogrenme: 'calis', calisma: 'calis',
  quiz: 'alistirma', sinavlar: 'sinav',
}
const LAST_COURSE_KEY = 'knot.lastCourse'

export function rememberCourse(id) {
  try { if (id) localStorage.setItem(LAST_COURSE_KEY, id) } catch { /* özel mod */ }
}
export function lastCourse() {
  try { return localStorage.getItem(LAST_COURSE_KEY) || null } catch { return null }
}

const splitHash = (hash) => hash.replace(/^#\/?/, '').split('/').filter(Boolean)

/**
 * Eski adresin yeni karşılığı ("#/..."), adres zaten güncelse null.
 * Genel #/quiz ve #/sinav son çalışılan dersin sekmesine, ders yoksa Derslere gider.
 */
export function canonicalHash(hash, last = lastCourse()) {
  const parts = splitHash(hash)
  // Kısa süre var olan #/dersler/:id/test/<bölüm> adresleri bölümün kendi sekmesine gider.
  if (parts[0] === 'dersler' && parts[1] && parts[2] === 'test') {
    return `#/dersler/${parts[1]}/${['sinav', 'kontrol'].includes(parts[3]) ? parts[3] : 'alistirma'}`
  }
  if (parts[0] === 'dersler' && parts[1] && TAB_ALIAS[parts[2]]) {
    return `#/dersler/${parts[1]}/${TAB_ALIAS[parts[2]]}${parts.length > 3 ? '/' + parts.slice(3).join('/') : ''}`
  }
  if (parts.length === 1 && (parts[0] === 'quiz' || parts[0] === 'sinav' || parts[0] === 'kendin-anlat')) {
    const tab = parts[0] === 'quiz' ? 'alistirma' : parts[0] === 'sinav' ? 'sinav' : 'kontrol'
    return last ? `#/dersler/${last}/${tab}` : '#/dersler'
  }
  if (parts[0] === 'analitik' || parts[0] === 'analiz') return '#/sonuclar'
  return null
}

export function parseHash(hash) {
  const parts = splitHash(canonicalHash(hash) ?? hash)
  if (parts[0] === 'dersler') {
    const id = parts[1]
    if (!id) return { section: 'courses', view: 'list' }
    if (parts[2] === 'videolar') return { section: 'courses', view: 'videos', courseId: id }
    const tab = COURSE_TABS.includes(parts[2]) ? parts[2] : DEFAULT_TAB
    return { section: 'courses', view: 'course', courseId: id, tab }
  }
  if (parts[1] === 'sec' && TOOL_OF_PATH[parts[0]]) return { section: 'courses', view: 'tool-home', tool: TOOL_OF_PATH[parts[0]] }
  if (parts[0] === 'sonuclar') return { section: 'results', view: 'analytics' }
  if (parts.length === 0) return { section: 'home', view: 'home' }
  return { section: 'home', view: 'notfound' }
}

const TOOL_OF_PATH = { quiz: 'alistirma', sinav: 'sinav', 'kendin-anlat': 'kontrol' }
const MOCK_COURSE_PATH = /^\/dersler\/(veri-yapilari|algoritmalar|veritabani|yazilim)(\/|$)/

// Menüdeki Quiz / Sınav / Kendin Anlat girişleri önce ders seçtirir (tek ders varsa doğrudan açılır).
const SECTION_PATH = { home: '/', courses: '/dersler', quiz: '/quiz/sec', exam: '/sinav/sec', selfcheck: '/kendin-anlat/sec', results: '/sonuclar' }
// Ders sekmesine göre menüde hangi giriş yanar.
export const sectionOf = (route) => {
  if (route.view === 'course') return { alistirma: 'quiz', sinav: 'exam', kontrol: 'selfcheck' }[route.tab] || 'courses'
  if (route.view === 'tool-home') return { alistirma: 'quiz', sinav: 'exam', kontrol: 'selfcheck' }[route.tool]
  return route.section
}
export const pathFor = (section) => SECTION_PATH[section]

// Gezinme dışında paylaşılan durum yok: dersler, materyaller ve yanıtlar gerçek API'den gelir (src/api).

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

export function AppProvider({ children }) {
  const [route, setRoute] = useState(() => parseHash(window.location.hash))
  const [menuOpen, setMenuOpen] = useState(false)
  const intent = useRef(null)

  useEffect(() => {
    const on = () => {
      // Eski adres açıldıysa adres çubuğu da yeni adrese çevrilir (geri tuşu eski adrese dönmez).
      const canon = canonicalHash(window.location.hash)
      if (canon) window.history.replaceState(null, '', canon)
      setRoute(parseHash(window.location.hash))
      setMenuOpen(false)
    }
    on()
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  // Genel Alıştırma/Sınav adresleri son çalışılan derse gider.
  useEffect(() => { if (route.view === 'course') rememberCourse(route.courseId) }, [route.view, route.courseId])

  const navigate = useCallback((rawPath, nextIntent) => {
    // Örnek ekranlar (Bugün, Alıştırma, Sonuçlarım) eski örnek ders adreslerine bağlanır; gerçek
    // derslerin kimlikleri farklıdır. Bu bağlantılar gerçek ders listesine yönlendirilir.
    const mockLink = MOCK_COURSE_PATH.test(rawPath)
    const canon = canonicalHash(`#${rawPath}`)
    const path = mockLink ? '/dersler' : canon ? canon.slice(1) : rawPath
    intent.current = mockLink ? null : nextIntent || null
    const target = `#${path}`
    if (window.location.hash === target) setRoute(parseHash(target))
    else window.location.hash = target
  }, [])

  // Sayfalar arası niyet (ör. Sonuçlarım → çalışma alanında sor) bir kez tüketilir.
  const takeIntent = useCallback(() => {
    const i = intent.current
    intent.current = null
    return i
  }, [])

  const value = useMemo(
    () => ({ route, navigate, takeIntent, menuOpen, setMenuOpen }),
    [route, navigate, takeIntent, menuOpen],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
