// Tasarım token'larını (src/index.css @theme + src/product.css :root / :root[data-theme='dark'])
// anlatımlı ders videosunun görüntü üreticisi için JSON'a çevirir. Renklerin tek kaynağı CSS'tir;
// Python tarafında hex elle yazılmaz.
//   node scripts/export-design-tokens.mjs          → JSON'u yeniden yazar
//   node scripts/export-design-tokens.mjs --check  → dosya CSS ile uyumlu değilse 1 ile çıkar
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(root, 'ai-service/src/knot_rag/lesson_video/design_tokens.json')
const read = (p) => readFileSync(resolve(root, p), 'utf8')

/** `selector { ... }` bloğunun gövdesi (iç içe süslü parantez yok varsayılır: token blokları düzdür). */
function block(css, selector) {
  const at = css.indexOf(selector + ' {')
  if (at < 0) throw new Error(`blok bulunamadı: ${selector}`)
  const start = css.indexOf('{', at) + 1
  return css.slice(start, css.indexOf('}', start))
}

function colors(body) {
  const out = {}
  for (const m of body.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2].toLowerCase()
  return out
}

export function build() {
  const index = read('src/index.css')
  const product = read('src/product.css')
  const light = { ...colors(block(index, '@theme')), ...colors(block(product, ':root')) }
  const dark = { ...light, ...colors(block(product, ":root[data-theme='dark']")) }
  const fonts = {}
  for (const m of block(index, '@theme').matchAll(/--font-(sans|mono|serif):\s*([^;]+);/g)) {
    fonts[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1])
  }
  return { _generated: 'scripts/export-design-tokens.mjs — elle düzenleme', light, dark, fonts }
}

const text = JSON.stringify(build(), null, 2) + '\n'
if (process.argv.includes('--check')) {
  let current = ''
  // Windows checkouts turn the committed file's line ends into CRLF; only the content is compared.
  try { current = readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') } catch { /* yok */ }
  if (current !== text) {
    console.error('design_tokens.json CSS ile uyumsuz: node scripts/export-design-tokens.mjs')
    process.exit(1)
  }
  console.log('design_tokens.json güncel')
} else {
  writeFileSync(OUT, text)
  console.log('yazıldı:', OUT)
}
