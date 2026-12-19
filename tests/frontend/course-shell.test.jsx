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

const topTab = async (name) => within(await screen.findByRole('navigation', { name: 'Ders bölümleri' })).getByRole('button', { name })
const topTabNow = (name) => within(screen.getByRole('navigation', { name: 'Ders bölümleri' })).getByRole('button', { name })

beforeEach(() => localStorage.clear())

describe('ders kabuğu', () => {
  test('shows back link, course name as the only h1, actions menu and the six tabs', async () => {
    open(`#/dersler/${C}/materyaller`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Veri Yapıları' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('button', { name: '← Dersler' })).toBeInTheDocument()
    expect(screen.getByLabelText('Ders eylemleri')).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Ders bölümleri' })).getAllByRole('button')
    expect(tabs.map((t) => t.textContent)).toEqual(['Çalış', 'Materyaller 2', 'Alıştırma', 'Sınav', 'Kendin Anlat', 'İlerleme'])
    expect(screen.getByRole('button', { name: 'Materyaller 2' })).toHaveAttribute('aria-current', 'page')
    await waitFor(() => expect(document.title).toBe('Materyaller · Veri Yapıları — K-not'))
  })

  test('the bare course address opens the Çalış tab and clicking a tab changes the address', async () => {
    open(`#/dersler/${C}`)
    expect(await topTab('Çalış')).toHaveAttribute('aria-current', 'page')
    await userEvent.click(topTabNow('Sınav'))
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/sinav`))
    expect(topTabNow('Sınav')).toHaveAttribute('aria-current', 'page')
  })

  test('Kendin Anlat is its own tab with the text box', async () => {
    open(`#/dersler/${C}/kontrol`)
    // The tab is loaded lazily; on a busy CI machine that can take longer than the default 1 s.
    expect(await screen.findByLabelText('Konuyu kendi cümlelerinle yaz', undefined, { timeout: 5000 })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Ders bölümleri' })).getByRole('button', { name: 'Kendin Anlat' })).toHaveAttribute('aria-current', 'page')
  })

  test('an old address is rewritten in the address bar and lands on the new tab', async () => {
    open(`#/dersler/${C}/quiz`)
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/alistirma`))
    expect(await topTab('Alıştırma')).toHaveAttribute('aria-current', 'page')
  })

  test('the side menu offers Bugün, Dersler, Quiz, Sınav, Kendin Anlat and Sonuçlarım', async () => {
    open('#/dersler')
    const nav = await screen.findByRole('navigation', { name: 'Ana gezinme' })
    expect(within(nav).getAllByRole('button').map((b) => b.getAttribute('aria-label')).slice(0, 7))
      .toEqual(['K-not Bugün', 'Bugün', 'Dersler', 'Quiz', 'Sınav', 'Kendin Anlat', 'Sonuçlarım'])
  })

  test('the last studied course is remembered for the general #/quiz address', async () => {
    open(`#/dersler/${C}/ilerleme`)
    await screen.findByRole('button', { name: 'İlerleme' })
    expect(localStorage.getItem('knot.lastCourse')).toBe(C)
    window.location.hash = '#/quiz'
    await waitFor(() => expect(window.location.hash).toBe(`#/dersler/${C}/alistirma`))
  })
})

describe('sekme geçişlerinde istekler', () => {
  test('the course is asked for once, and the course list not at all', async () => {
    const { calls } = fakeApi({
      [`GET /courses/${C}`]: { body: SHELL_COURSE },
      [`GET /courses/${C}/documents`]: { body: [doc('m1', 'READY')] },
      [`GET /courses/${C}/knowledge/materials`]: { body: { materials: [] } },
      [`GET /courses/${C}/quizzes`]: { body: [] },
    })
    signIn()
    window.location.hash = `#/dersler/${C}/calis`
    render(<App />)
    const tabs = await screen.findByRole('navigation', { name: 'Ders bölümleri' })
    const count = (path) => calls.filter((c) => c.method === 'GET' && c.path === path).length
    const materials = `/courses/${C}/knowledge/materials`
    await waitFor(() => expect(count(materials)).toBe(1))
    await userEvent.click(within(tabs).getByRole('button', { name: /^Materyaller/ }))
    await waitFor(() => expect(count(`/courses/${C}/documents`)).toBe(1))
    await userEvent.click(within(tabs).getByRole('button', { name: 'Alıştırma' }))
    expect(await screen.findByLabelText('Soru türü')).toBeInTheDocument()
    expect(screen.queryByLabelText('Ders')).not.toBeInTheDocument()
    await userEvent.click(within(tabs).getByRole('button', { name: 'Çalış' }))
    expect(await screen.findByPlaceholderText(/Dersin hakkında bir soru sor/, undefined, { timeout: 5000 })).toBeInTheDocument()
    expect(count(`/courses/${C}`)).toBe(1)
    expect(count('/courses')).toBe(0)
  })
})
