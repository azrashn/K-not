#!/usr/bin/env node
/**
 * Arayüz envanteri: CSS tekrarları, renk sayıları, !important, @media, keyfi Tailwind değerleri,
 * kullanılmayan sınıflar ve yazı aileleri. Sayıları elle yazma; bu betik üretir:
 *
 *   npm run ui:inventory            # docs/arayuz/envanter.md dosyasını yazar
 *   npm run ui:inventory -- --stdout
 *
 * Bağımlılık yok (kendi küçük CSS ayrıştırıcısı). Salt okur; kodu değiştirmez.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')
const CSS_FILES = ['src/index.css', 'src/product.css', 'src/board.css', 'src/fonts.css']
const rel = (p) => path.relative(ROOT, p).replaceAll('\\', '/')

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
const srcFiles = walk(SRC)
const codeFiles = srcFiles.filter((f) => /\.(jsx?|tsx?)$/.test(f))

/** Yorumları siler ama satır sayısını korur (satır numaraları doğru kalsın). */
const blank = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))

/** Küçük CSS ayrıştırıcı: kural = { selector, line, media[], decls:[{prop,value,line}] } */
function parseCss(text) {
  const src = blank(text)
  const rules = []
  const atMedia = []
  const stack = [] // { kind:'media'|'other'|'rule', ... }
  let buf = ''
  let line = 1
  let startLine = 1
  const mediaNow = () => stack.filter((s) => s.kind === 'media').map((s) => s.text)
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (ch === '\n') line++
    if (ch === '{') {
      const head = buf.trim()
      if (head.startsWith('@media')) { const t = head.replace(/\s+/g, ' '); atMedia.push({ text: t, line: startLine }); stack.push({ kind: 'media', text: t }) }
      else if (head.startsWith('@')) stack.push({ kind: 'other', text: head })
      else {
        const inKeyframes = stack.some((s) => s.kind === 'other' && /^@(-\w+-)?keyframes|^@font-face/.test(s.text))
        stack.push({ kind: 'rule', rule: { selector: head.replace(/\s+/g, ' '), line: startLine, media: mediaNow(), decls: [], skip: inKeyframes } })
      }
      buf = ''; startLine = line
    } else if (ch === '}') {
      const top = stack.pop()
      if (top?.kind === 'rule') { addDecls(top.rule, buf, startLine); rules.push(top.rule) }
      else if (top?.kind === 'other' && /^@font-face/.test(top.text)) { const r = { selector: '@font-face', line: startLine, media: [], decls: [], skip: true }; addDecls(r, buf, startLine); rules.push(r) }
      buf = ''; startLine = line
    } else if (ch === ';' && stack.at(-1)?.kind !== 'rule' && !/^@font-face/.test(stack.at(-1)?.text ?? '')) {
      buf = ''; startLine = line // @import/@tailwind/@plugin;
    } else {
      if (buf.trim() === '' && !/\s/.test(ch)) startLine = line
      buf += ch
    }
  }
  return { rules, atMedia }
}
function addDecls(rule, body, endLine) {
  const startLine = endLine - (body.match(/\n/g)?.length ?? 0)
  let ln = startLine
  for (const part of body.split(/;(?![^(]*\))/)) {
    const lead = part.match(/^\s*/)[0].match(/\n/g)?.length ?? 0
    ln += lead
    const m = part.trim().match(/^([-\w]+)\s*:\s*([\s\S]+)$/)
    if (m) rule.decls.push({ prop: m[1], value: m[2].trim(), line: ln })
    ln += (part.trim().match(/\n/g)?.length ?? 0)
  }
}

const css = {}
for (const f of CSS_FILES) {
  const full = path.join(ROOT, f)
  let text
  try { text = readFileSync(full, 'utf8') } catch { continue }
  css[f] = { text, lines: text.replace(/\n$/, '').split('\n').length, ...parseCss(text) }
}

const out = []
const P = (s = '') => out.push(s)
const count = (re, s) => (s.match(re) ?? []).length

// ---------- 1. Dosya özeti
P('# Arayüz envanteri')
P()
P('> Bu belge `scripts/ui-inventory.mjs` ile üretilir; elle düzenleme. Yeniden üretmek için: `npm run ui:inventory` (= `node scripts/ui-inventory.mjs`).')
P('> Salt okurdur: kodu, CSS\'i ya da tasarımı değiştirmez. Sayımlar yorumları dışarıda bırakır.')
P()
P('## 1. CSS dosyaları: özet sayılar')
P()
P('| Dosya | Satır | Kural | `#hex` (toplam / benzersiz) | `rgb()/rgba()` | `hsl()/oklch()` | `!important` | `@media` |')
P('|---|---:|---:|---:|---:|---:|---:|---:|')
const hexAll = {}
for (const [f, c] of Object.entries(css)) {
  const t = blank(c.text)
  const hex = t.match(/#[0-9a-fA-F]{3,8}\b/g)?.filter((h) => [4, 5, 7, 9].includes(h.length)) ?? []
  hexAll[f] = hex
  P(`| \`${f}\` | ${c.lines} | ${c.rules.filter((r) => !r.skip).length} | ${hex.length} / ${new Set(hex.map((h) => h.toLowerCase())).size} | ${count(/\brgba?\(/g, t)} | ${count(/\b(hsla?|oklch|oklab|lab|lch)\(/g, t)} | ${count(/!important/g, t)} | ${c.atMedia.length} |`)
}
P()

// ---------- 2. Tekrarlanan seçiciler
P('## 2. Birden çok kez tanımlanan seçiciler')
P()
P('Aynı seçici metni (boşluklar normalize, `@media` bağlamı ayrı sayılır) birden çok kuralda geçiyorsa listelenir. Biçim: `dosya:satır`.')
P()
const bySel = new Map()
for (const [f, c] of Object.entries(css)) {
  for (const r of c.rules) {
    if (r.skip || !r.selector) continue
    const key = `${r.media.join(' && ') || '(medya yok)'}\u0000${r.selector}`
    if (!bySel.has(key)) bySel.set(key, [])
    bySel.get(key).push(`${f.replace('src/', '')}:${r.line}`)
  }
}
const dups = [...bySel].filter(([, v]) => v.length > 1).sort((a, b) => b[1].length - a[1].length)
const dupExtra = dups.reduce((n, [, v]) => n + v.length - 1, 0)
P(`Tekrarlanan seçici sayısı: **${dups.length}** (fazladan tanım: **${dupExtra}**). Dosya içi / dosyalar arası ayrımı için her satır konumları gösterir.`)
P()
P('| Tanım | Seçici | Medya bağlamı | Konumlar |')
P('|---:|---|---|---|')
for (const [key, locs] of dups) {
  const [media, sel] = key.split('\u0000')
  P(`| ${locs.length} | \`${sel.replaceAll('|', '\\|')}\` | ${media === '(medya yok)' ? '—' : `\`${media.replaceAll('|', '\\|')}\``} | ${locs.join(', ')} |`)
}
P()

// ---------- 3. @media
P('## 3. `@media` listesi')
P()
const mq = new Map()
for (const [f, c] of Object.entries(css)) for (const m of c.atMedia) { const k = m.text.replace(/^@media\s*/, ''); if (!mq.has(k)) mq.set(k, []); mq.get(k).push(`${f.replace('src/', '')}:${m.line}`) }
P(`Benzersiz koşul: **${mq.size}**, toplam blok: **${[...mq.values()].reduce((n, v) => n + v.length, 0)}**.`)
P()
P('| Koşul | Blok | Konumlar |')
P('|---|---:|---|')
for (const [k, v] of [...mq].sort((a, b) => b[1].length - a[1].length)) P(`| \`${k.replaceAll('|', '\\|')}\` | ${v.length} | ${v.join(', ')} |`)
P()

// ---------- 4. !important
P('## 4. `!important` kullanımı')
P()
const imp = []
for (const [f, c] of Object.entries(css)) for (const r of c.rules) for (const d of r.decls) if (/!important/.test(d.value)) imp.push(`| \`${f.replace('src/', '')}:${d.line}\` | \`${r.selector.replaceAll('|', '\\|')}\` | \`${d.prop}\` |`)
P(`Toplam: **${imp.length}**`)
P()
if (imp.length) { P('| Konum | Seçici | Özellik |'); P('|---|---|---|'); imp.forEach((l) => P(l)) ; P() }

// ---------- 5. Renk değerleri
P('## 5. Sabit renk değerleri (token dışı)')
P()
P('Token tanımı sayılan satırlar (`--color-…:` / `--…:` ile başlayan custom property) hariç tutulur; kalanlar kural gövdesinde sabit yazılmış renklerdir.')
P()
P('| Dosya | Token tanımında | Kural gövdesinde sabit `#hex` | Kural gövdesinde `rgb()/rgba()` |')
P('|---|---:|---:|---:|')
const colorRe = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)/g
const hardcoded = {}
for (const [f, c] of Object.entries(css)) {
  let inTok = 0, hx = 0, rg = 0
  hardcoded[f] = new Map()
  for (const r of c.rules) for (const d of r.decls) {
    const hits = (d.value.match(colorRe) ?? []).filter((h) => !h.startsWith('#') || [4, 5, 7, 9].includes(h.length))
    if (!hits.length) continue
    if (d.prop.startsWith('--')) inTok += hits.length
    else for (const h of hits) { if (h.startsWith('#')) hx++; else rg++; hardcoded[f].set(h.toLowerCase().replace(/\s+/g, ''), (hardcoded[f].get(h.toLowerCase().replace(/\s+/g, '')) ?? 0) + 1) }
  }
  P(`| \`${f}\` | ${inTok} | ${hx} | ${rg} |`)
}
P()
for (const [f, m] of Object.entries(hardcoded)) {
  if (!m.size) continue
  P(`<details><summary><code>${f}</code>: sabit renk değerleri (${m.size} benzersiz)</summary>`)
  P()
  P('| Değer | Kullanım |')
  P('|---|---:|')
  for (const [k, n] of [...m].sort((a, b) => b[1] - a[1])) P(`| \`${k}\` | ${n} |`)
  P()
  P('</details>')
  P()
}

// ---------- 6. Keyfi Tailwind değerleri
P('## 6. JSX\'te keyfi Tailwind değerleri')
P()
P('`className` içinde köşeli parantezli değerler (`text-[15px]`, `w-[420px]`, `bg-[#fff]`, `shadow-[0_0_0_1px_var(--x)]` …). Biçim: `dosya:satır`.')
P()
const arb = []
const arbRe = /(?<![\w\]])((?:[a-z0-9-]+:)*-?[a-z][a-z0-9-]*-\[[^\]\s]+\])/g
for (const f of codeFiles) {
  const lines = readFileSync(f, 'utf8').split('\n')
  lines.forEach((l, i) => { for (const m of l.matchAll(arbRe)) arb.push({ file: rel(f), line: i + 1, v: m[1] }) })
}
const arbFiles = new Map()
for (const a of arb) arbFiles.set(a.file, (arbFiles.get(a.file) ?? 0) + 1)
P(`Toplam: **${arb.length}** kullanım, **${new Set(arb.map((a) => a.v)).size}** benzersiz değer, **${arbFiles.size}** dosya.`)
P()
P('| Dosya | Kullanım |')
P('|---|---:|')
for (const [f, n] of [...arbFiles].sort((a, b) => b[1] - a[1])) P(`| \`${f}\` | ${n} |`)
P()
const kinds = { 'font-size (`text-[…px]`)': 0, 'renk/token (`#hex`, `var(--…)`)': 0, 'boyut/aralık': 0, 'diğer': 0 }
for (const a of arb) {
  if (/^(?:[a-z0-9-]+:)*text-\[\d/.test(a.v)) kinds['font-size (`text-[…px]`)']++
  else if (/#[0-9a-f]{3,8}|var\(--color|rgb/i.test(a.v)) kinds['renk/token (`#hex`, `var(--…)`)']++
  else if (/^(?:[a-z0-9-]+:)*-?(w|h|min-w|max-w|min-h|max-h|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|size|top|left|right|bottom|inset|rounded|leading|tracking)-\[/.test(a.v)) kinds['boyut/aralık']++
  else kinds['diğer']++
}
P('| Tür | Kullanım |')
P('|---|---:|')
for (const [k, n] of Object.entries(kinds)) P(`| ${k} | ${n} |`)
P()
P(`<details><summary>Tüm kullanımlar (${arb.length})</summary>`)
P()
P('| Konum | Değer |')
P('|---|---|')
for (const a of arb) P(`| \`${a.file}:${a.line}\` | \`${a.v.replaceAll('|', '\\|')}\` |`)
P()
P('</details>')
P()

// ---------- 7. src içinde geçmeyen sınıflar
P('## 7. `src` içinde hiç geçmeyen CSS sınıfları')
P()
P('Yöntem: CSS dosyalarındaki `.sınıf` seçicileri ile `src/**/*.{js,jsx}` ile `index.html` içindeki tüm sözcük-benzeri belirteçler karşılaştırılır. Bir sınıf adı JS/JSX/HTML\'de belirteç olarak hiç geçmiyorsa "geçmeyen" sayılır. **Sınırlar:** `` `tone-${x}` `` gibi dinamik birleştirmeler sözcük olarak görünmez; bu yüzden önek taşıyan adlar ayrıca "dinamik olabilir" işaretlenir. Tailwind `@apply`/token sınıfları (`index.css` `@theme`) sınıf sayılmaz. `.katex-*` sınıflarını KaTeX kütüphanesi üretir (gerçekte kullanılır).')
P()
const tokens = new Set()
const dynPrefixes = new Set()
const textFiles = [...codeFiles, path.join(ROOT, 'index.html')]
for (const f of textFiles) {
  const t = readFileSync(f, 'utf8')
  for (const m of t.matchAll(/[A-Za-z_][\w-]*/g)) tokens.add(m[0])
  for (const m of t.matchAll(/([A-Za-z][\w-]*-)\$\{/g)) dynPrefixes.add(m[1])
  for (const m of t.matchAll(/['"`]([A-Za-z][\w-]*-)['"`]\s*\+/g)) dynPrefixes.add(m[1])
}
const classDefs = new Map() // ad -> [dosya:satır]
for (const [f, c] of Object.entries(css)) {
  for (const r of c.rules) {
    if (r.skip || !r.selector || r.selector.startsWith('@')) continue
    for (const m of r.selector.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) {
      if (!classDefs.has(m[1])) classDefs.set(m[1], [])
      classDefs.get(m[1]).push(`${f.replace('src/', '')}:${r.line}`)
    }
  }
}
const unused = [], maybeDyn = []
for (const [name, locs] of classDefs) {
  if (tokens.has(name)) continue
  const dyn = [...dynPrefixes].some((p) => name.startsWith(p))
  ;(dyn ? maybeDyn : unused).push([name, locs])
}
P(`Tanımlı benzersiz sınıf: **${classDefs.size}**. JS/JSX/HTML'de geçmeyen: **${unused.length}**. Ek olarak dinamik önekle eşleşen (kullanılıyor olabilir): **${maybeDyn.length}**.`)
P()
P('| Sınıf | Tanım konumları |')
P('|---|---|')
for (const [n, l] of unused.sort((a, b) => a[0].localeCompare(b[0]))) P(`| \`.${n}\` | ${[...new Set(l)].join(', ')} |`)
P()
if (maybeDyn.length) {
  P(`<details><summary>Dinamik önekle eşleşenler (${maybeDyn.length})</summary>`)
  P()
  P('| Sınıf | Tanım konumları |')
  P('|---|---|')
  for (const [n, l] of maybeDyn.sort((a, b) => a[0].localeCompare(b[0]))) P(`| \`.${n}\` | ${[...new Set(l)].join(', ')} |`)
  P()
  P('</details>')
  P()
}

// ---------- 8. Yazı aileleri
P('## 8. Yazı aileleri ve kullanıldıkları yerler')
P()
P('### 8.1 Yüklenen aileler (`src/fonts.css` `@font-face`)')
P()
const faces = new Map()
for (const r of css['src/fonts.css']?.rules ?? []) if (r.selector === '@font-face') {
  const fam = r.decls.find((d) => d.prop === 'font-family')?.value.replace(/['"]/g, '')
  const w = r.decls.find((d) => d.prop === 'font-weight')?.value ?? ''
  if (fam) { if (!faces.has(fam)) faces.set(fam, []); faces.get(fam).push(w) }
}
P('| Aile | Yüz sayısı | Ağırlıklar |')
P('|---|---:|---|')
for (const [k, v] of faces) P(`| ${k} | ${v.length} | ${v.join(', ')} |`)
P()
P('### 8.2 CSS `font-family` bildirimleri')
P()
const ff = new Map()
for (const [f, c] of Object.entries(css)) for (const r of c.rules) if (!r.skip) for (const d of r.decls) if (d.prop === 'font-family' || (d.prop === 'font' && /\//.test(d.value))) {
  const v = d.value.replace(/\s+/g, ' ')
  if (!ff.has(v)) ff.set(v, [])
  ff.get(v).push(`${f.replace('src/', '')}:${d.line} (\`${r.selector.length > 50 ? r.selector.slice(0, 47) + '…' : r.selector}\`)`)
}
P(`Benzersiz değer: **${ff.size}**, toplam bildirim: **${[...ff.values()].reduce((n, v) => n + v.length, 0)}**.`)
P()
P('| Değer | Adet | Nerede |')
P('|---|---:|---|')
for (const [v, locs] of [...ff].sort((a, b) => b[1].length - a[1].length)) P(`| \`${v.replaceAll('|', '\\|')}\` | ${locs.length} | ${locs.slice(0, 12).join('; ').replaceAll('|', '\\|')}${locs.length > 12 ? `; … (+${locs.length - 12})` : ''} |`)
P()
P('Not: `var(--font-sans|mono|serif)` değerleri `src/index.css` içindeki `@theme` tanımlarına çözülür.')
P()
P('### 8.3 JSX\'te yazı ailesi sınıfları')
P()
const famClass = { 'font-sans': 0, 'font-mono': 0, 'font-serif': 0, 'font-hand': 0, 'display': 0, 'font-[…] (keyfi)': 0 }
const famFiles = {}
for (const f of codeFiles) {
  const t = readFileSync(f, 'utf8')
  const tally = (key, n) => { if (!n) return; famClass[key] += n; (famFiles[key] ??= new Map()).set(rel(f), n) }
  tally('font-sans', count(/(?<![\w-])font-sans(?![\w-])/g, t))
  tally('font-mono', count(/(?<![\w-])font-mono(?![\w-])/g, t))
  tally('font-serif', count(/(?<![\w-])font-serif(?![\w-])/g, t))
  tally('font-hand', count(/(?<![\w-])font-hand(?![\w-])/g, t))
  tally('display', count(/className=(?:"[^"]*|\{[^}]*)(?<![\w-])display(?![\w-])/g, t))
  tally('font-[…] (keyfi)', count(/(?<![\w-])font-\[[^\]]+\]/g, t))
}
P('| Sınıf | JSX kullanımı | Dosyalar (adet) |')
P('|---|---:|---|')
for (const [k, n] of Object.entries(famClass)) {
  const files = famFiles[k] ? [...famFiles[k]].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([f, c]) => `${f.replace('src/', '')} (${c})`).join(', ') : '—'
  P(`| \`${k}\` | ${n} | ${files} |`)
}
P()
P('`display` sınıfı `src/index.css` içinde serif ailesine (Newsreader) bağlıdır; `font-hand` `src/board.css` içinde sans\'a yönlendirilmiştir.')
P()

const md = out.join('\n') + '\n'
if (process.argv.includes('--stdout')) process.stdout.write(md)
else {
  const dest = path.join(ROOT, 'docs', 'arayuz', 'envanter.md')
  mkdirSync(path.dirname(dest), { recursive: true })
  writeFileSync(dest, md)
  console.log(`Yazıldı: ${rel(dest)} (${md.split('\n').length} satır)`)
}
