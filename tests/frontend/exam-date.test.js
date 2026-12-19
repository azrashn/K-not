import { expect, test } from 'vitest'
import { examDateLabel, isUpcoming, splitUpcoming, todayKey } from '../../src/lib/exam-date'
import { examsOf } from '../../src/components/ExamResults'

const NOW = new Date(2026, 11, 18, 10, 0)

test('todayKey and isUpcoming compare plain YYYY-MM-DD dates', () => {
  expect(todayKey(NOW)).toBe('2026-12-18')
  expect(isUpcoming('2026-12-18', NOW)).toBe(true)
  expect(isUpcoming('2026-12-17', NOW)).toBe(false)
  expect(isUpcoming(null, NOW)).toBe(false)
})

test('examDateLabel gives a short Turkish day and month', () => {
  expect(examDateLabel('2026-12-24')).toMatch(/^24 Ara/)
  expect(examDateLabel(null)).toBe('')
})

test('splitUpcoming puts the nearest exam first and keeps the rest', () => {
  const cs = [
    { id: 'a', exam_date: null },
    { id: 'b', exam_date: '2027-01-10' },
    { id: 'c', exam_date: '2026-12-20' },
    { id: 'd', exam_date: '2026-11-01' },
  ]
  const { upcoming, others } = splitUpcoming(cs, NOW)
  expect(upcoming.map((c) => c.id)).toEqual(['c', 'b'])
  expect(others.map((c) => c.id)).toEqual(['a', 'd'])
})

test('examsOf keeps only prepared exams, newest first', () => {
  const r = examsOf([
    [{ id: '1', status: 'READY', created_at: '2026-12-01T10:00:00Z' }, { id: '2', status: 'FAILED', created_at: '2026-12-05T10:00:00Z' }],
    [{ id: '3', status: 'PARTIAL', created_at: '2026-12-10T10:00:00Z' }, { id: '4', status: 'GENERATING', created_at: '2026-12-11T10:00:00Z' }],
  ])
  expect(r.map((e) => e.id)).toEqual(['3', '1'])
})
