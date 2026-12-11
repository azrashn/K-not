#!/usr/bin/env node
/**
 * Arayüz ekran görüntüleri (tasarım dili kararı için gözle karşılaştırma).
 *
 *   KNOT_SNAP_PASSWORD=... npm run ui:snap -- --label once
 *
 * Çalışan uygulamaya bağlanır (varsayılan http://localhost:5173), seed hesapla giriş yapar ve
 * her ekranı 3 boyut x 2 tema olarak `output/ui/<etiket>/<ekran>-<boyut>-<tema>.png` yazar.
 *
 * Ortam değişkenleri (parola koda yazılmaz):
 *   KNOT_SNAP_PASSWORD  zorunlu; seed hesabın parolası
 *   KNOT_SNAP_EMAIL     varsayılan ayse@knot.local
 *   KNOT_SNAP_URL       varsayılan http://localhost:5173
 *   CHROMIUM_PATH       isteğe bağlı tarayıcı yolu (yoksa kurulu Chrome/Edge denenir)
 *
 * Seçenekler: --label <ad> (zorunlu), --only a,b (ekran adı süzgeci), --sizes desktop,tablet,mobile,
 *             --themes light,dark, --ask-timeout <sn> (yerel model bekleme süresi, varsayılan 60).
 * Alınamayan ekranlar `output/ui/<etiket>/_rapor.json` ve konsola nedeniyle yazılır.
 * Görüntüler commit edilmez (`output/` .gitignore'dadır).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def }

const label = opt('label')
if (!label || !/^[\w.-]+$/.test(label)) { console.error('Kullanım: npm run ui:snap -- --label <etiket>'); process.exit(2) }
const PASSWORD = process.env.KNOT_SNAP_PASSWORD
if (!PASSWORD) { console.error('KNOT_SNAP_PASSWORD ortam değişkeni gerekli (seed hesabın parolası).'); process.exit(2) }
const EMAIL = process.env.KNOT_SNAP_EMAIL || 'ayse@knot.local'
const BASE = (process.env.KNOT_SNAP_URL || 'http://localhost:5173').replace(/\/$/, '')
const ASK_MS = Number(opt('ask-timeout', '60')) * 1000

const ALL_SIZES = { desktop: { width: 1440, height: 900 }, tablet: { width: 768, height: 1024 }, mobile: { width: 390, height: 844 } }
const sizeNames = opt('sizes', 'desktop,tablet,mobile').split(',').filter((s) => ALL_SIZES[s])
const themes = opt('themes', 'light,dark').split(',').filter((t) => t === 'light' || t === 'dark')
const only = opt('only') ? new Set(opt('only').split(',')) : null

const OUT = path.join(ROOT, 'output', 'ui', label)
mkdirSync(OUT, { recursive: true })

const failures = new Map() // ekran -> neden
const taken = []
const note = (screen, why) => { if (!failures.has(screen)) { failures.set(screen, why); console.log(`  ! ${screen}: ${why}`) } }

async function launch() {
  const attempts = []
  if (process.env.CHROMIUM_PATH) attempts.push({ executablePath: process.env.CHROMIUM_PATH })
  attempts.push({}, { channel: 'chrome' }, { channel: 'msedge' })
  let last
  for (const a of attempts) {
    try { return await chromium.launch(a) } catch (e) { last = e }
  }
  throw new Error(`Tarayıcı açılamadı (CHROMIUM_PATH ver ya da Chrome/Edge kur): ${String(last?.message).split('\n')[0]}`)
}

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
  await page.evaluate(() => document.fonts?.ready).catch(() => {})
  await page.waitForTimeout(500)
}

/** Dar ekranlarda asistan bölmesi kapalı/sekmeli gelir; soru kutusu görünene kadar açar. */
async function openAssistant(page) {
  const box = page.locator('#unified-question')
  for (const name of ['Sor', 'Asistanı aç', 'Sohbet']) {
    if (await box.isVisible().catch(() => false)) return
    const b = page.getByRole('button', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first()
    if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(600) }
  }
}

async function login(browser) {
  const ctx = await browser.newContext({ viewport: ALL_SIZES.desktop })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/#/`)
  await page.getByLabel('E-posta').fill(EMAIL)
  await page.getByLabel('Parola').fill(PASSWORD)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForFunction(() => !!sessionStorage.getItem('knot.session'), null, { timeout: 15000 })
    .catch(() => { throw new Error('Giriş başarısız (e-posta/parola ya da arka uç kapalı)') })
  const session = await page.evaluate(() => sessionStorage.getItem('knot.session'))
  const api = (url) => page.evaluate(async (u) => {
    const { token } = JSON.parse(sessionStorage.getItem('knot.session'))
    const r = await fetch('/api' + u, { headers: { Authorization: `Bearer ${token}` } })
    return r.ok ? r.json() : null
  }, url)
  const courses = await api('/courses')
  const list = Array.isArray(courses) ? courses : courses?.items || courses?.courses || []
  const courseId = list[0]?.id ?? list[0]?.courseId
  let chats = []
  if (courseId) { const c = await api(`/courses/${courseId}/knowledge/conversations`); chats = Array.isArray(c) ? c : c?.items || c?.conversations || [] }
  await ctx.close()
  return { session, courseId: courseId == null ? null : String(courseId), chats }
}

/** Ekran tanımları: ad, adres (null = ders gerekir), isteğe bağlı hazırlık. */
function screens({ courseId, chats }) {
  const c = courseId
  return [
    { name: 'giris', anon: true, hash: '#/' },
    { name: 'bugun', hash: '#/' },
    { name: 'dersler', hash: '#/dersler' },
    { name: 'ders-calis', hash: c && `#/dersler/${c}/calis` },
    { name: 'ders-materyaller', hash: c && `#/dersler/${c}/materyaller` },
    { name: 'ders-alistirma', hash: c && `#/dersler/${c}/alistirma` },
    { name: 'ders-sinav', hash: c && `#/dersler/${c}/sinav` },
    { name: 'ders-ilerleme', hash: c && `#/dersler/${c}/ilerleme` },
    { name: 'calisma-bos', hash: c && `#/dersler/${c}/calis` },
    {
      name: 'calisma-soru', hash: c && `#/dersler/${c}/calis`,
      prep: async (page) => {
        await openAssistant(page)
        const box = page.locator('#unified-question')
        await box.fill('Bu dersin ana konularını kısaca özetler misin?')
        await page.locator('button.send-arrow').click()
        await page.locator('button.send-arrow[aria-label="İnceleniyor…"]').waitFor({ timeout: 10000 }).catch(() => {})
        const done = await page.locator('button.send-arrow:not([aria-label="İnceleniyor…"])').waitFor({ timeout: ASK_MS }).then(() => true, () => false)
        if (!done) throw new Error(`soru gönderildi ama ${ASK_MS / 1000} sn içinde cevap gelmedi (yerel model/AI servisi yok ya da yavaş olabilir)`)
        const err = await page.locator('[data-turn-error]').first().textContent({ timeout: 1000 }).catch(() => null)
        if (err) throw new Error(`cevap yerine hata döndü: ${err.replace(/\s+/g, ' ').slice(0, 140)}`)
        await page.waitForTimeout(1500)
      },
    },
    {
      name: 'calisma-kayitli', hash: c && `#/dersler/${c}/calis`,
      prep: async (page) => {
        if (!chats.length) throw new Error('bu derste kayıtlı konuşma yok')
        await openAssistant(page)
        await page.locator('summary[aria-label="Konuşma seçenekleri"]').click()
        await page.getByLabel('Konuşma geçmişi').selectOption(String(chats[0].id))
        await page.waitForTimeout(2500)
      },
    },
    { name: 'video', hash: c && `#/dersler/${c}/videolar` },
    {
      name: 'alistirma-soru', hash: c && `#/dersler/${c}/alistirma`,
      prep: async (page) => {
        await page.getByRole('button', { name: 'Alıştırma hazırla' }).click()
        const ok = await page.locator('.quiz-question').first().waitFor({ timeout: ASK_MS }).then(() => true, () => false)
        if (!ok) {
          const why = await page.locator('.product-error, .product-note, [role=alert]').first().textContent({ timeout: 1000 }).catch(() => '')
          throw new Error(`alıştırma hazırlanamadı (${ASK_MS / 1000} sn)${why ? `: ${why.replace(/\s+/g, ' ').slice(0, 160)}` : '; sayfada hata metni yok (model yavaş ya da materyal yok olabilir)'}`)
        }
        await page.waitForTimeout(800)
      },
    },
    { name: 'sinav', hash: '#/sinav/sec' },
    { name: 'sonuclarim', hash: '#/sonuclar' },
    { name: '404', hash: '#/boyle-bir-sayfa-yok' },
  ].filter((s) => !only || only.has(s.name))
}

async function main() {
  console.log(`Çıktı: ${OUT}`)
  const browser = await launch()
  let ctxInfo
  let loginError = null
  try { ctxInfo = await login(browser) } catch (e) { loginError = e.message; console.error(`  ! ${loginError}: yalnız giriş açılışı (oturumsuz) ekranları alınacak`); ctxInfo = { session: null, courseId: null, chats: [] } }
  if (!loginError && !ctxInfo.courseId) console.log('  ! hesapta ders yok: ders ekranları atlanacak')

  const list = screens(ctxInfo)
  for (const sizeName of sizeNames) {
    for (const theme of themes) {
      const ctx = await browser.newContext({ viewport: ALL_SIZES[sizeName], reducedMotion: 'reduce', colorScheme: theme })
      await ctx.addInitScript(([t, session]) => {
        try { localStorage.setItem('knot-theme', t) } catch { /* özel mod */ }
        try { if (session) sessionStorage.setItem('knot.session', session) } catch { /* */ }
      }, [theme, ctxInfo.session])
      for (const s of list) {
        if (!s.anon && loginError) { note(s.name, loginError); continue }
        if (!s.hash) { note(s.name, 'hesapta ders yok'); continue }
        const page = await ctx.newPage()
        const file = `${s.name}-${sizeName}-${theme}.png`
        try {
          if (s.anon) {
            // Giriş ekranı: oturum olmadan. Temiz bir bağlamda açılır.
            const anon = await browser.newContext({ viewport: ALL_SIZES[sizeName], reducedMotion: 'reduce', colorScheme: theme })
            await anon.addInitScript((t) => { try { localStorage.setItem('knot-theme', t) } catch { /* */ } }, theme)
            const p = await anon.newPage()
            await p.goto(`${BASE}/${s.hash}`); await settle(p)
            await p.screenshot({ path: path.join(OUT, file), fullPage: true })
            await anon.close()
          } else {
            await page.goto(`${BASE}/${s.hash}`)
            await settle(page)
            if (s.prep) { await s.prep(page); await settle(page) }
            await page.screenshot({ path: path.join(OUT, file), fullPage: true })
          }
          taken.push(file)
          console.log(`  ✓ ${file}`)
        } catch (e) {
          note(s.name, String(e.message).split('\n')[0])
        } finally { await page.close().catch(() => {}) }
      }
      await ctx.close()
    }
  }
  await browser.close()
  const report = { label, base: BASE, taken: taken.length, failures: Object.fromEntries(failures) }
  writeFileSync(path.join(OUT, '_rapor.json'), JSON.stringify(report, null, 2))
  console.log(`\n${taken.length} görüntü → ${OUT}`)
  if (failures.size) console.log(`Alınamayan ekranlar: ${[...failures].map(([k, v]) => `${k} (${v})`).join('; ')}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
