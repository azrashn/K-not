import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import ExamsHome from '../../src/pages/ExamsHome'
import { NAV } from '../../src/components/NavRail'
import { parseHash, pathFor, sectionOf } from '../../src/app/store'
import { api } from '../../src/api/endpoints'

const nav = vi.fn()
vi.mock('../../src/api/endpoints')
vi.mock('../../src/app/store', async (orig) => ({ ...(await orig()), useApp: () => ({ navigate: nav }) }))
vi.mock('../../src/components/PageBits', () => ({ MobileBar: () => null }))

beforeEach(() => nav.mockClear())

test('the menu has Bugün, Dersler, Quiz, Sınav, Kendin Anlat and Sonuçlarım', () => {
  expect(NAV.map((n) => n.label)).toEqual(['Bugün', 'Dersler', 'Quiz', 'Sınav', 'Kendin Anlat', 'Sonuçlarım'])
  expect(pathFor('quiz')).toBe('/quiz/sec')
  expect(pathFor('exam')).toBe('/sinav/sec')
  expect(pathFor('selfcheck')).toBe('/kendin-anlat/sec')
  expect(pathFor('results')).toBe('/sonuclar')
  expect(parseHash('#/dersler/c1/sinav')).toEqual({ section: 'courses', view: 'course', courseId: 'c1', tab: 'sinav' })
  expect(parseHash('#/dersler/c1/sinavlar')).toEqual({ section: 'courses', view: 'course', courseId: 'c1', tab: 'sinav' })
  expect(parseHash('#/sinav/sec')).toEqual({ section: 'courses', view: 'tool-home', tool: 'sinav' })
  expect(parseHash('#/quiz/sec')).toEqual({ section: 'courses', view: 'tool-home', tool: 'alistirma' })
  expect(parseHash('#/kendin-anlat/sec')).toEqual({ section: 'courses', view: 'tool-home', tool: 'kontrol' })
})

test('the menu highlights the entry of the open course tab', () => {
  expect(sectionOf(parseHash('#/dersler/c1/alistirma'))).toBe('quiz')
  expect(sectionOf(parseHash('#/dersler/c1/kontrol'))).toBe('selfcheck')
  expect(sectionOf(parseHash('#/dersler/c1/calis'))).toBe('courses')
  expect(sectionOf(parseHash('#/sinav/sec'))).toBe('exam')
})

test('with one course the exam page of that course opens directly', async () => {
  api.courses.mockResolvedValue([{ id: 'c1', code: 'BIL 211', name: 'Veri Yapıları', term: 'Güz' }])
  render(<ExamsHome />)
  await vi.waitFor(() => expect(nav).toHaveBeenCalledWith('/dersler/c1/sinav'))
})

test('with several courses the student picks one', async () => {
  api.courses.mockResolvedValue([
    { id: 'c1', code: 'BIL 211', name: 'Veri Yapıları', term: 'Güz' },
    { id: 'c2', code: 'BIL 304', name: 'Bilgisayar Ağları', term: 'Güz' },
  ])
  const user = userEvent.setup()
  render(<ExamsHome />)
  await user.click(await screen.findByRole('button', { name: /Bilgisayar Ağları/ }))
  expect(nav).toHaveBeenCalledWith('/dersler/c2/sinav')
})

test('Faz L: pages and menu tabs are not colour-coded; red stays a status colour only', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync('src/product.css', 'utf8')
  expect(css).not.toMatch(/\.nav-tab\[data-tone='[a-z]+'\] \{ --tab:/)
  expect(css).not.toMatch(/\.product-title\[data-tone='[a-z]+'\] \{ --page:/)
  expect(css).toMatch(/--tone-red: var\(--color-kopuk\)/) // red is the "kaynakta yok" status colour
  api.courses.mockResolvedValue([{ id: 'c1', code: 'A', name: 'Ders A', term: 'Güz' }, { id: 'c2', code: 'B', name: 'Ders B', term: 'Güz' }])
  const { container } = render(<ExamsHome />)
  await screen.findByRole('button', { name: /Ders B/ })
  expect(container.querySelector('.product-title')).toHaveAttribute('data-tone', 'red')
})

test('the course picker hides the internal code of personal courses but keeps real course codes', async () => {
  api.courses.mockResolvedValue([
    { id: 'c1', code: 'P-39b7bfc3-ec3b-48ac', name: 'JAVA 1', term: 'Kişisel' },
    { id: 'c2', code: 'BIL 211', name: 'Veri Yapıları', term: 'Güz 2026' },
  ])
  render(<ExamsHome />)
  await screen.findByRole('button', { name: /JAVA 1/ })
  expect(screen.queryByText(/P-39b7bfc3/)).not.toBeInTheDocument()
  expect(screen.getByText('BIL 211')).toBeInTheDocument()
})
