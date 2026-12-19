import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// T2: ders kartında spiral tel, şerit ve eğik hover yoktur.
const css = readFileSync('src/product.css', 'utf8')

test('the course card carries no spiral wire, spine or tilt', () => {
  expect(css).not.toMatch(/card-wire|--wire|Spiral defter teli|--spine/)
  expect(css).not.toMatch(/rotate\(/)
  expect(readFileSync('src/pages/Courses.jsx', 'utf8')).not.toMatch(/card-wire/)
})

test('the course card has a 1px border', () => {
  expect(css).toMatch(/\.course-card \{[^}]*border: 1px solid/)
})
