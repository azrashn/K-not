import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import AnswerText from '../../src/components/AnswerText'

const text = 'TCP bağlantı kurar. UDP her zaman daha güvenlidir. TCP sıralı teslim sağlar.'
const sentences = [
  { start: 0, end: 19, text: 'TCP bağlantı kurar.', label: 'SUPPORTED', reason: 'WORDS_FOUND_IN_SOURCE' },
  { start: 20, end: 50, text: 'UDP her zaman daha güvenlidir.', label: 'UNSUPPORTED', reason: 'LOW_COVERAGE' },
  { start: 51, end: 76, text: 'TCP sıralı teslim sağlar.', label: 'SUPPORTED', reason: 'WORDS_FOUND_IN_SOURCE' },
]

test('only the unsupported sentence is marked, with a text label and a count (no percentage)', () => {
  const { container } = render(<AnswerText text={text} sentences={sentences} summary={{ total: 3, found: 2, not_compared: 0 }} />)
  const marks = container.querySelectorAll('mark.claim-unsupported')
  expect(marks).toHaveLength(1)
  expect(marks[0]).toHaveTextContent('UDP her zaman daha güvenlidir.')
  expect(marks[0]).toHaveAttribute('aria-label', 'Kaynakta bulunamadı: UDP her zaman daha güvenlidir.')
  expect(screen.getByRole('note')).toHaveTextContent('3 cümleden 2 tanesi kaynakta bulundu.')
  expect(container.textContent).not.toMatch(/%/)
})

test('not-compared sentences are reported and never called found', () => {
  const only = [{ ...sentences[0], label: 'ANCHORED', reason: 'TERMS_FOUND_TRANSLATED' }]
  const { container } = render(<AnswerText text={text} sentences={only} summary={{ total: 1, found: 0, not_compared: 1 }} />)
  expect(container.querySelector('mark')).toBeNull()
  expect(screen.getByRole('note')).toHaveTextContent('1 cümleden 0 tanesi kaynakta bulundu. 1 cümle karşılaştırılamadı.')
})

test('old messages without the fields are shown as plain text', () => {
  const { container } = render(<AnswerText text={text} />)
  expect(container.querySelector('mark')).toBeNull()
  expect(screen.queryByRole('note')).toBeNull()
})
