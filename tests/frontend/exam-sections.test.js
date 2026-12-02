import { expect, test } from 'vitest'
import { examSections } from '../../src/lib/exam'

const q = (id, kind, extra = {}) => ({ id, kind, question: id, ...extra })

test('questions are grouped by kind in paper order, each keeping its own order', () => {
  const sections = examSections([q('o1', 'OPEN'), q('m1', 'MULTIPLE_CHOICE'), q('t1', 'TRUE_FALSE'), q('m2', 'MULTIPLE_CHOICE'), q('s1', 'SHORT_ANSWER')])
  expect(sections.map((s) => s.kind)).toEqual(['MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER', 'OPEN'])
  expect(sections[0].items.map((x) => x.id)).toEqual(['m1', 'm2'])
})

test('a question whose source is gone closes the paper in a section of its own', () => {
  const sections = examSections([q('m1', 'MULTIPLE_CHOICE'), { id: 'gone', available: false }])
  expect(sections.map((s) => s.kind)).toEqual(['MULTIPLE_CHOICE', 'OTHER'])
})

test('no questions, no sections', () => {
  expect(examSections(undefined)).toEqual([])
})
