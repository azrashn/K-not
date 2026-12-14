import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import AnswerText from '../../src/components/AnswerText'

const text = 'TCP bağlantı kurar. UDP her zaman daha güvenlidir. TCP sıralı teslim sağlar.'
const claims = [
  { text: 'TCP bağlantı kurar.', support: { label: 'SUPPORTED' } },
  { text: 'UDP her zaman daha güvenlidir.', support: { label: 'UNSUPPORTED' } },
  { text: 'TCP sıralı teslim sağlar.', support: { label: 'SUPPORTED' } },
]

test('only the unsupported sentence is marked, with a text label and a count (no percentage)', () => {
  const { container } = render(<AnswerText text={text} claims={claims} />)
  const marks = container.querySelectorAll('mark.claim-unsupported')
  expect(marks).toHaveLength(1)
  expect(marks[0]).toHaveTextContent('UDP her zaman daha güvenlidir.')
  expect(marks[0]).toHaveAttribute('aria-label', 'Kaynakta bulunamadı: UDP her zaman daha güvenlidir.')
  expect(screen.getByRole('note')).toHaveTextContent('3 cümleden 2’i kaynakta bulundu · 1 cümle doğrulanamadı')
  expect(container.textContent).not.toMatch(/%/)
})

test('nothing is marked and no summary shows when every sentence is supported or unchecked', () => {
  const { container } = render(<AnswerText text={text} claims={claims.map((c) => ({ ...c, support: { label: 'SUPPORTED' } }))} />)
  expect(container.querySelector('mark')).toBeNull()
  expect(screen.queryByRole('note')).toBeNull()
})
