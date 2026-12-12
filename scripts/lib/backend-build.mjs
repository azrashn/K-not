// start:all için backend derleme kontrolü: backend/src ya da backend/prisma altındaki en yeni dosya
// dist/main.js'ten yeniyse derleme eskidir (git pull sonrası ön yüz kaynaktan, backend eski dist'ten çalışmasın).
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

/** Klasör ağacındaki en yeni dosya: { file, mtimeMs } ya da hiç dosya yoksa null. */
export function newestFile(dirs) {
  let best = null
  const walk = (dir) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) {
        const mtimeMs = statSync(p).mtimeMs
        if (!best || mtimeMs > best.mtimeMs) best = { file: p, mtimeMs }
      }
    }
  }
  for (const d of dirs) walk(d)
  return best
}

/**
 * Derleme gerekiyor mu? dist/main.js yoksa null döner (karar start()'taki "npm run setup" mesajınındır).
 * Aksi hâlde { stale, newest } : stale, kaynak dist/main.js'ten yeniyse true.
 */
export function backendBuildState(backendDir) {
  const dist = path.join(backendDir, 'dist', 'main.js')
  if (!existsSync(dist)) return null
  const newest = newestFile([path.join(backendDir, 'src'), path.join(backendDir, 'prisma')])
  return { stale: Boolean(newest && newest.mtimeMs > statSync(dist).mtimeMs), newest: newest?.file ?? null }
}

/** backend klasöründe `npm run build`. Windows'ta npm bir .cmd olduğu için kabuk gerekir; komut tek dize
 *  verilir (kabukla birlikte argüman dizisi Node'un DEP0190 uyarısını verir). Değişken bir değer içermez. */
export function runBackendBuild(backendDir, run = spawnSync) {
  const r = run('npm run build', { cwd: backendDir, stdio: 'inherit', shell: true })
  return !r.error && r.status === 0
}
