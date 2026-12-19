import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import MaterialSummary from '../../src/components/MaterialSummary'
import ToolsGrid from '../../src/pages/workspace/ToolsGrid'
import { api } from '../../src/api/endpoints'

vi.mock('../../src/api/endpoints', () => ({ api: { materialFlashcards: vi.fn(), materialSummary: vi.fn(), lessonVideoStatus: vi.fn(() => Promise.resolve({ available: false, reasons: [] })), lessonVideos: vi.fn() } }))

test('review cards show the question first and the answer on demand', async () => {
  api.materialFlashcards.mockResolvedValue({ method: 'model', items: [{ front: 'TCP nasıl başlar?', back: 'Üç yollu el sıkışma.', quote: 'x', source: { id: 's1', location: { page: 1 } } }] })
  render(<MaterialSummary courseId="c1" material={{ id: 'pdf_1' }} onOpenSource={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Tekrar kartları hazırla' }))
  expect(await screen.findByText('TCP nasıl başlar?')).toBeInTheDocument()
  expect(screen.getByText('Üç yollu el sıkışma.')).not.toBeVisible()
  expect(api.materialFlashcards).toHaveBeenCalledWith('c1', 'pdf_1')
})

test('the short explanation tile needs an open source', () => {
  const onQuick = vi.fn()
  const props = { courseId: 'c1', navigate: vi.fn(), turns: [], question: '', onQuick }
  const { rerender } = render(<ToolsGrid {...props} quickReady={false} />)
  expect(screen.getByRole('button', { name: /Kısaca anlat/ })).toBeDisabled()
  rerender(<ToolsGrid {...props} quickReady />)
  fireEvent.click(screen.getByRole('button', { name: /Kısaca anlat/ }))
  expect(onQuick).toHaveBeenCalled()
})
