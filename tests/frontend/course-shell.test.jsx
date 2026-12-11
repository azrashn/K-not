import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test } from 'vitest'
import App from '../../src/App'
import { COURSE, doc, fakeApi, signIn } from './fake-api'

const C = COURSE.id
const SHELL_COURSE = { ...COURSE, can_manage: true, material_count: 2 }

function open(hash) {
  fakeApi({
    [`GET /courses/${C}`]: { body: SHELL_COURSE },
    [`GET /courses/${C}/documents`]: { body: [doc('m1', 'READY')] },
    [`GET /courses/${C}/coverage`]: { status: 404, body: { error: { code: 'NOT_FOUND', message_tr: 'yok' } } },
  })
  signIn()
  window.location.hash = hash
  return render(<App />)
}

beforeEach(() => localStorage.clear())

describe('ders kabuğu', () => {
  test('shows back link, course name as the only h1, actions menu and the four tabs', async () => {
    open(`#/dersler/${C}/materyaller`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Veri Yapıları' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('button', { name: '← Dersler' })).toBeInTheDocument()
    expect(screen.getByLabelText('Ders eylemleri')).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Ders bölümleri' })).getAllByRole('button')
    expect(tabs.map((t) => t.textContent)).toEqual(['Çalış', 'Materyaller 2', 'Test et', 'İlerleme'])
    expect(screen.getByRole('button', { name: 'Materyaller 2' })).toHaveAttribute('aria-current', 'page')
    await waitFor(() => expect(document.title).toBe('Materyaller · Veri Yapıları — K-not'))
  })

  test('the bare course address opens the Çalış tab and clicking a tab changes the address', async () => {
    open(`#/dersler/${C}`)
    expect(await screen.findByRole('button', { name: 'Çalış' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(screen.getByRole('button', { name: 'Test et' }))
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/test`))
    expect(screen.getByRole('button', { name: 'Test et' })).toHaveAttribute('aria-current', 'page')
  })

  test('Test et groups Alıştırma, Sınav and Beni kontrol et as its own sections', async () => {
    open(`#/dersler/${C}/test`)
    const sections = within(await screen.findByRole('navigation', { name: 'Test bölümleri' })).getAllByRole('button')
    expect(sections.map((b) => b.textContent)).toEqual(['Alıştırma', 'Sınav', 'Beni kontrol et'])
    expect(sections[0]).toHaveAttribute('aria-current', 'page')
    await userEvent.click(sections[2])
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/test/kontrol`))
    expect(await screen.findByLabelText('Konuyu kendi cümlelerinle yaz')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Test et' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(screen.getByRole('button', { name: 'Sınav' }))
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/test/sinav`))
  })

  test('an old address is rewritten in the address bar and lands on the new tab', async () => {
    open(`#/dersler/${C}/quiz`)
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/test/alistirma`))
    expect(await screen.findByRole('button', { name: 'Test et' })).toHaveAttribute('aria-current', 'page')
  })

  test('the side menu offers Bugün, Dersler and Sonuçlarım only', async () => {
    open('#/dersler')
    const nav = await screen.findByRole('navigation', { name: 'Ana gezinme' })
    expect(within(nav).getAllByRole('button').map((b) => b.getAttribute('aria-label')).slice(0, 4))
      .toEqual(['K-not Bugün', 'Bugün', 'Dersler', 'Sonuçlarım'])
  })

  test('the last studied course is remembered for the general #/quiz address', async () => {
    open(`#/dersler/${C}/ilerleme`)
    await screen.findByRole('button', { name: 'İlerleme' })
    expect(localStorage.getItem('knot.lastCourse')).toBe(C)
    window.location.hash = '#/quiz'
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/test/alistirma`))
  })
})
