import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { NavButton } from '../../src/components/NavRail'

const Icon = () => null

test('a menu button is named by its label in both layouts', () => {
  const item = { id: 'courses', label: 'Dersler', Icon }
  const { rerender } = render(<NavButton item={item} current={false} onSelect={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Dersler' })).toBeInTheDocument()
  rerender(<NavButton item={item} current onSelect={vi.fn()} vertical={false} />)
  expect(screen.getByRole('button', { name: 'Dersler' })).toHaveAttribute('aria-current', 'page')
})
