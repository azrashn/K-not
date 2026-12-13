import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { backendBuildState, runBackendBuild } from '../../scripts/lib/backend-build.mjs'

function backendAt(times) {
  const dir = mkdtempSync(path.join(tmpdir(), 'knot-build-'))
  for (const [rel, seconds] of Object.entries(times)) {
    const file = path.join(dir, rel)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, '')
    utimesSync(file, seconds, seconds)
  }
  return dir
}

test('no dist/main.js: no decision here (start() still says "npm run setup")', () => {
  expect(backendBuildState(backendAt({ 'src/main.ts': 100 }))).toBeNull()
})

test('sources older than dist/main.js: no build', () => {
  const dir = backendAt({ 'src/main.ts': 100, 'src/learning/x.ts': 150, 'prisma/schema.prisma': 120, 'dist/main.js': 200 })
  expect(backendBuildState(dir)).toEqual({ stale: false, newest: path.join(dir, 'src', 'learning', 'x.ts') })
})

test('a newer file under src/ or prisma/ means the build is stale', () => {
  const src = backendAt({ 'src/learning/learning.controller.ts': 300, 'dist/main.js': 200 })
  expect(backendBuildState(src)).toEqual({ stale: true, newest: path.join(src, 'src', 'learning', 'learning.controller.ts') })
  const prisma = backendAt({ 'src/main.ts': 100, 'prisma/migrations/1/migration.sql': 300, 'dist/main.js': 200 })
  expect(backendBuildState(prisma).stale).toBe(true)
})

test('files outside src/ and prisma/ do not count', () => {
  expect(backendBuildState(backendAt({ 'src/main.ts': 100, 'README.md': 900, 'dist/main.js': 200 })).stale).toBe(false)
})

test('the build runs "npm run build" in the backend folder and reports failure', () => {
  const calls = []
  const ok = runBackendBuild('/b', (cmd, opts) => { calls.push([cmd, opts.cwd, opts.shell]); return { status: 0 } })
  expect(ok).toBe(true)
  expect(calls).toEqual([['npm run build', '/b', true]])
  expect(runBackendBuild('/b', () => ({ status: 2 }))).toBe(false)
  expect(runBackendBuild('/b', () => ({ status: null, error: new Error('ENOENT') }))).toBe(false)
})
