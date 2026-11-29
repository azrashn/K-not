import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync('src/product.css', 'utf8')

test('E2E VO1: a long viewer title stays on one line, shortened, and the tabs wrap instead', () => {
  const rules = [...css.matchAll(/\.viewer-top > header h2 \{([^}]*)\}/g)].map((m) => m[1]).join(';')
  expect(rules).toMatch(/white-space: nowrap/)
  expect(rules).toMatch(/text-overflow: ellipsis/)
  expect(rules).toMatch(/min-width: 0/)
  expect(css).toMatch(/\.viewer-top \{ flex-wrap: wrap;/)
  const jsx = readFileSync('src/pages/LearningWorkspace.jsx', 'utf8')
  expect(jsx).toMatch(/<h2 title=\{selected\?\.title/) // the full name on hover
})
