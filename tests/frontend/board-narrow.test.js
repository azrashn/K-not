import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync('src/board.css', 'utf8')

test('E2E O1: board text breaks between words, not syllables', () => {
  const rule = css.match(/\.board-hand \{([^}]*)\}/)[1]
  expect(rule).toMatch(/word-break: normal/)
  expect(rule).toMatch(/hyphens: none/)
  expect(rule).not.toMatch(/break-all/)
})

test('the teacher column depends on the board width, not the window width', () => {
  // A wide window can still give the assistant column a narrow board.
  expect(css).not.toMatch(/@media \(min-width: 768px\) \{\s*\.board-scroll/)
  expect(css).toMatch(/@container \(min-width: 600px\) \{\s*\.board-scroll/)
  const narrow = css.match(/@container \(max-width: 440px\) \{([\s\S]*?)\n\}/)[1]
  expect(narrow).toMatch(/\.board-aside \{ display: none; \}/)
})
