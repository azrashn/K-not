import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import Thread from '../../src/pages/workspace/Thread'

vi.mock('../../src/api/endpoints', () => ({ api: {} }))

const props = {
  boardVisible: false, chatScroll: { current: null }, turns: [], hasReadyMaterial: true, references: [],
  busy: true, materials: [], onChatScroll: vi.fn(),
}

test('the text being written is shown as an unchecked draft', () => {
  const { rerender } = render(<Thread {...props} draft="" />)
  expect(screen.getByRole('status')).toHaveTextContent('Kaynaklar inceleniyor')
  rerender(<Thread {...props} draft="TCP bağlantı kurar." />)
  expect(screen.getByText('TCP bağlantı kurar.')).toBeInTheDocument()
  expect(screen.getByText(/henüz kaynakla kontrol edilmedi/)).toBeInTheDocument()
})
