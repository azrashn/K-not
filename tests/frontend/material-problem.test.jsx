import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

vi.mock('../../src/api/endpoints', () => ({
  api: { document: vi.fn(async () => ({ status: { error: { code: 'CORRUPT_PDF', message_tr: 'Dosya bozuk görünüyor. Yeniden yüklemeyi dene.' } } })) },
}))
import MaterialProblem from '../../src/components/MaterialProblem'

test('a failed PDF shows the server reason and the next steps', async () => {
  const onRetry = vi.fn(), onReupload = vi.fn()
  render(<MaterialProblem material={{ id: 'pdf_1', kind: 'PDF', source_id: '1', retryable: true }} onRetry={onRetry} onReupload={onReupload} />)
  expect(await screen.findByText('Dosya bozuk görünüyor. Yeniden yüklemeyi dene.')).toBeInTheDocument()
  expect(screen.getByText(/soru cevaplarında ve sayımlarda kullanılmıyor/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }))
  await userEvent.click(screen.getByRole('button', { name: 'Yeniden yükle' }))
  expect(onRetry).toHaveBeenCalledOnce()
  expect(onReupload).toHaveBeenCalledOnce()
})

test('a material that cannot be retried only offers a new upload', () => {
  render(<MaterialProblem material={{ id: 'video_1', kind: 'VIDEO', source_id: '1', retryable: false }} onRetry={vi.fn()} onReupload={vi.fn()} />)
  expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull()
  expect(screen.getByText('Dosya hazırlanırken bir sorun oluştu.')).toBeInTheDocument()
})
