import { act, render } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import TeacherStage from '../../src/components/board/TeacherStage'

afterEach(() => vi.useRealTimers())

test('while the step is being told the mouth keeps changing shape', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] })
  const source = { current: () => ({ playing: true, waiting: false, soundOn: false, audio: null, step: 0, phase: 'talking', pen: null, mark: null, sources: null, sinceSourcesMs: null }) }
  const { container } = render(<TeacherStage source={source} />)
  const seen = new Set()
  for (let i = 0; i < 20; i++) {
    await act(() => vi.advanceTimersByTimeAsync(150))
    seen.add(container.querySelector('.t-mouth').getAttribute('ry'))
  }
  expect(seen.size).toBeGreaterThan(4)
})
