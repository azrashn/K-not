import { expect, test } from 'vitest'
import { defaultPoints, scoreAnswer } from '../../src/lib/exam-score'

test('points add up to 100 and open questions weigh more', () => {
  const points = defaultPoints([{ id: 'a', kind: 'MULTIPLE_CHOICE' }, { id: 'b', kind: 'TRUE_FALSE' }, { id: 'c', kind: 'OPEN' }])
  expect(points.a + points.b + points.c).toBe(100)
  expect(points.c).toBeGreaterThan(points.a)
})

test('a keyed answer is all or nothing; a written one is only suggested from the source sentences', () => {
  expect(scoreAnswer({ score: 1 }, 'x', 10)).toEqual({ earned: 10, suggested: false })
  expect(scoreAnswer({ score: 0 }, 'x', 10)).toEqual({ earned: 0, suggested: false })
  expect(scoreAnswer(null, '', 10)).toEqual({ earned: 0, suggested: false })
  const open = { score: null, key_points: [{ text: 'Kuyruk ilk girenin ilk çıktığı yapıdır.', main: true }, { text: 'Yığın ise sonradan ekleneni önce verir.' }] }
  expect(scoreAnswer(open, 'Kuyrukta ilk giren ilk çıkar, yapı böyledir.', 9)).toEqual({ earned: 6, suggested: true })
  expect(scoreAnswer(open, 'bilmiyorum', 9)).toEqual({ earned: 0, suggested: true })
})
