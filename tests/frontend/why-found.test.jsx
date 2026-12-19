import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import WhyFound from '../../src/components/WhyFound'

const ev = [
  { id: 's1', title: 'Örnek ağlar notu', location: { kind: 'page', page: 4 }, why_found: { keyword_rank: 1, semantic_rank: 2, candidates: 4, shared_terms: ['TCP', 'segmentleri'] } },
  { id: 's3', title: 'Örnek ders videosu', location: { kind: 'video', start_ms: 30000, end_ms: 40000 }, why_found: { keyword_rank: 2, semantic_rank: null, candidates: 4, shared_terms: [] } },
  { id: 'x9', title: 'Öğrencinin seçtiği kaynak', location: { kind: 'page', page: 2 }, why_found: null },
]

test('rank numbers and shared words are shown; no raw score or percentage', () => {
  const { container } = render(<WhyFound evidence={ev} />)
  expect(screen.getByText('Neden bu kaynak?')).toBeInTheDocument()
  expect(screen.getByText('1. / 4')).toBeInTheDocument()
  expect(screen.getByText('ölçülmedi')).toBeInTheDocument()
  expect(screen.getByText('yok')).toBeInTheDocument()
  expect(screen.getByText('TCP, segmentleri')).toBeInTheDocument()
  expect(screen.getByText('Arama bulmadı; sen seçtin ya da açık sayfaydı.')).toBeInTheDocument()
  expect(container.textContent).not.toMatch(/%/)
})

test('nothing is drawn when no source carries why_found', () => {
  const { container } = render(<WhyFound evidence={[{ id: 'a', why_found: null }, { id: 'b' }]} />)
  expect(container).toBeEmptyDOMElement()
  const empty = render(<WhyFound evidence={[]} />)
  expect(empty.container).toBeEmptyDOMElement()
})
