import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { backendBuildState } from '../../scripts/lib/build-check.mjs'

function backend() {
  const dir = mkdtempSync(path.join(tmpdir(), 'knot-build-'))
  for (const d of ['src/learning', 'src/generated', 'dist', 'prisma/migrations']) mkdirSync(path.join(dir, d), { recursive: true })
  const files = ['src/main.ts', 'src/learning/x.ts', 'src/generated/client.ts', 'prisma/schema.prisma', 'package.json', 'tsconfig.build.json', 'dist/main.js']
  for (const f of files) writeFileSync(path.join(dir, f), '')
  const at = (f, seconds) => utimesSync(path.join(dir, f), seconds, seconds)
  for (const f of files) at(f, 1000)
  at('dist/main.js', 2000)
  return { dir, at }
}

describe('backend build check', () => {
  test('a dist newer than every source is up to date', () => {
    const { dir } = backend()
    expect(backendBuildState(dir)).toEqual({ stale: false, reason: '' })
  })
  test('a source file changed after the build (main pulled) needs a build', () => {
    const { dir, at } = backend()
    at('src/learning/x.ts', 3000)
    expect(backendBuildState(dir)).toMatchObject({ stale: true, reason: expect.stringContaining('backend/src') })
  })
  test('a newer Prisma schema needs a build; the generated client alone does not', () => {
    const { dir, at } = backend()
    at('src/generated/client.ts', 3000)
    expect(backendBuildState(dir).stale).toBe(false)
    at('prisma/schema.prisma', 3000)
    expect(backendBuildState(dir)).toMatchObject({ stale: true, reason: expect.stringContaining('schema.prisma') })
  })
  test('no dist at all needs a build', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'knot-build-'))
    expect(backendBuildState(dir)).toMatchObject({ stale: true, reason: expect.stringContaining('dist/main.js yok') })
  })
})
