import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, test } from 'vitest'
import { clearUserScoped } from '../../src/api/session'

const css = readFileSync('src/product.css', 'utf8')

describe('small interface details from the E2E run', () => {
  afterEach(() => sessionStorage.clear())
  test('logging out removes the chat ids kept in the tab', () => {
    sessionStorage.setItem('knot.chat.course-1', 'chat-a')
    sessionStorage.setItem('other', 'keep')
    clearUserScoped('u1')
    expect(sessionStorage.getItem('knot.chat.course-1')).toBeNull()
    expect(sessionStorage.getItem('other')).toBe('keep')
  })
  test('the heading marker draws within 300 ms and per line', () => {
    expect(css).toMatch(/animation: evidence-sweep 300ms/)
    expect(css).not.toMatch(/evidence-sweep 650ms/)
    expect(css).toMatch(/-webkit-box-decoration-break: clone/)
  })
  test('the course workspace heading uses the accent, not the blue tone', () => {
    expect(css).not.toMatch(/\.workspace-heading \{ --page: var\(--tone-blue\); \}/)
    expect(css).not.toMatch(/\.board-show:not\(\[data-variant='text'\]\) \{ background: var\(--tone-blue\)/)
  })
})
