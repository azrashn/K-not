// Backend derlemesi (backend/dist) kaynaktan eski mi? `npm run start:all` eski dist ile başlarsa yeni uçlar
// 404 verir (main çekildikten sonra derleme unutulduğunda). Saf kısım: yalnızca dosya zamanlarını karşılaştırır.
import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

/** Bir dizindeki (alt dizinler dahil) en yeni dosya değişiklik zamanı (ms); dosya yoksa 0. */
export function newestMtime(target, { skip = ['node_modules', 'generated'] } = {}) {
  if (!existsSync(target)) return 0
  const st = statSync(target)
  if (!st.isDirectory()) return st.mtimeMs
  let newest = 0
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (skip.includes(entry.name)) continue
    newest = Math.max(newest, newestMtime(path.join(target, entry.name), { skip }))
  }
  return newest
}

/**
 * { stale, reason }: dist yoksa ya da backend/src, prisma/schema.prisma, prisma/migrations, tsconfig veya
 * package.json dist/main.js'ten yeniyse derleme gerekir. backend/src/generated (Prisma istemcisi) sayılmaz;
 * o, derlemenin kendisi tarafından üretilir.
 */
export function backendBuildState(backendDir) {
  const built = path.join(backendDir, 'dist', 'main.js')
  if (!existsSync(built)) return { stale: true, reason: 'backend/dist/main.js yok' }
  const builtAt = statSync(built).mtimeMs
  const sources = [
    ['backend/src', path.join(backendDir, 'src')],
    ['prisma/schema.prisma', path.join(backendDir, 'prisma', 'schema.prisma')],
    ['prisma/migrations', path.join(backendDir, 'prisma', 'migrations')],
    ['tsconfig.build.json', path.join(backendDir, 'tsconfig.build.json')],
    ['package.json', path.join(backendDir, 'package.json')],
  ]
  for (const [label, p] of sources) {
    if (newestMtime(p) > builtAt) return { stale: true, reason: `${label} derlemeden (dist) daha yeni` }
  }
  return { stale: false, reason: '' }
}
