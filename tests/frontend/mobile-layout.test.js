import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync('src/product.css', 'utf8')

test('E2E O9: the seven week stamps share one row at 390 px', () => {
  expect(css).toMatch(/\.week-strip ol \{ display: grid; grid-template-columns: repeat\(7, minmax\(0, 44px\)\)/)
  expect(css).toMatch(/\.week-stamp \{[^}]*width: min\(44px, 100%\);[^}]*aspect-ratio: 1/)
})

test('E2E O9: the mobile drawer sits above its own backdrop and its tabs are full width', () => {
  // The desktop rail and the drawer share aria-label "Ana gezinme"; the rail's z-index must not reach the drawer.
  expect(css).toMatch(/nav\[aria-label='Ana gezinme'\]:not\(\.nav-drawer\) \{ z-index: 2; \}/)
  expect(css).toMatch(/\.nav-tab\.nav-tab-row \{ width: 100%; margin-right: 0;/)
  expect(readFileSync('src/App.jsx', 'utf8')).toMatch(/className="nav-drawer fixed/)
})

test('E2E O9: the voice settings panel opens within the assistant header on a phone', () => {
  const block = css.match(/@media \(max-width: 640px\) \{\s*\.learning-assistant > header \{ position: relative; \}([\s\S]*?)\n\}/)[1]
  expect(block).toMatch(/\.voice-settings-panel \{ left: 0; right: 0; width: auto;/)
})
