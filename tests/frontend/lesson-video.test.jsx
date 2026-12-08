import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LessonVideoControls, { clearLessonVideoStatus } from '../../src/components/LessonVideo'
import { api } from '../../src/api/endpoints'
import { droppedNote, pagesFromEvidence, progressText, unavailableText } from '../../src/lib/lesson-video'

vi.mock('../../src/api/endpoints')

const pages = [{ material_id: 'pdf_c', page: 4 }]
const chapters = [
  { scene: 0, kind: 'intro', label: 'Giriş', startMs: 0, endMs: 2500 },
  { scene: 1, kind: 'page', label: 'Chapter_3 · s.4', materialId: 'pdf_c', page: 4, startMs: 2500, endMs: 20000, lineText: 'TCP bağlantı kurar' },
  { scene: 2, kind: 'page', label: 'Chapter_3 · s.5', materialId: 'pdf_c', page: 5, startMs: 20000, endMs: 42000 },
]
const ready = (extra = {}) => ({
  jobId: 'j1', status: 'READY', step: 4, steps: 4,
  urls: { file: '/v.mp4', captions: '/c.vtt', chapters: '/ch.vtt' },
  result: { dropped: 2, voiceLang: 'tr', durationMs: 42000, marks: [{ page: 4, start_ms: 2500 }], pages: [{ label: 'Chapter_3 · s.4' }] },
  ...extra,
})

beforeEach(() => {
  vi.resetAllMocks()
  clearLessonVideoStatus()
  api.lessonVideoStatus.mockResolvedValue({ available: true, reasons: [] })
  api.lessonVideos.mockResolvedValue({ videos: [] })
})

const view = (props = {}) => render(<LessonVideoControls courseId="c" pages={pages} question="TCP nedir?" {...props} />)

test('the button is off with a reason when the service is unavailable', async () => {
  api.lessonVideoStatus.mockResolvedValue({ available: false, reasons: ['FFMPEG_MISSING'] })
  view()
  const button = await screen.findByRole('button', { name: /Video olarak anlat/ })
  await waitFor(() => expect(button).toBeDisabled())
  expect(button).toHaveAttribute('title', 'Video aracı (ffmpeg) kurulu değil.')
  expect(unavailableText({ available: true })).toBeNull()
})

test('shows the server step counter without a percentage or time estimate', async () => {
  const user = userEvent.setup()
  api.createLessonVideo.mockResolvedValue({ jobId: 'j1' })
  api.lessonVideo.mockResolvedValue({ jobId: 'j1', status: 'RUNNING', step: 2, steps: 4 })
  view()
  const button = await screen.findByRole('button', { name: /Video olarak anlat/ })
  await waitFor(() => expect(button).toBeEnabled())
  await user.click(button)
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText('2/4 · Kaynakla doğrulanıyor')).toBeInTheDocument()
  expect(dialog.textContent).not.toMatch(/%|dakika|saniye kaldı/)
  expect(api.createLessonVideo).toHaveBeenCalledWith('c', expect.objectContaining({ pages, question: 'TCP nedir?' }))
})

test('ready: fixed note, dropped-beat note, captions track, chapter click seeks', async () => {
  const user = userEvent.setup()
  api.createLessonVideo.mockResolvedValue({ jobId: 'j1' })
  api.lessonVideo.mockResolvedValue(ready())
  api.lessonVideoChapters.mockResolvedValue({ chapters })
  const onOpenPage = vi.fn()
  view({ onOpenPage })
  const button = await screen.findByRole('button', { name: /Video olarak anlat/ })
  await waitFor(() => expect(button).toBeEnabled())
  await user.click(button)
  const dialog = await screen.findByRole('dialog')
  const list = await within(dialog).findByRole('list', { name: 'Bölümler' })
  expect(within(dialog).getByText(/her cümle kaynakla denetlendi/)).toBeInTheDocument()
  expect(within(dialog).getByText('2 cümle kaynakla doğrulanamadığı için çıkarıldı.')).toBeInTheDocument()
  const video = dialog.querySelector('video')
  expect(video.querySelector('track[kind="captions"]')).not.toBeNull()
  expect(within(list).getAllByRole('listitem')).toHaveLength(2) // intro card is not a chapter
  video.play = vi.fn().mockResolvedValue()
  await user.click(within(list).getByRole('button', { name: /s\.5/ }))
  expect(video.currentTime).toBe(20)
  await user.click(within(list).getAllByRole('button', { name: 'Kaynak sayfayı aç' })[0])
  expect(onOpenPage).toHaveBeenCalledWith(expect.objectContaining({ page: 4, materialId: 'pdf_c' }))
})

test('a failed job offers a retry with the server message', async () => {
  const user = userEvent.setup()
  api.createLessonVideo.mockRejectedValue(Object.assign(new Error('Hazırlanan bir videon var; bitince yenisini başlatabilirsin.'), { code: 'RATE_LIMITED' }))
  view()
  const button = await screen.findByRole('button', { name: /Video olarak anlat/ })
  await waitFor(() => expect(button).toBeEnabled())
  await user.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Hazırlanan bir videon var')
  expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeInTheDocument()
})

test('helpers: pages from evidence skip videos and duplicates, notes stay honest', () => {
  const ev = [
    { material_id: 'v', location: { kind: 'video', start_ms: 1 } },
    { material_id: 'pdf_c', location: { kind: 'page', page: 4 } },
    { material_id: 'pdf_c', location: { kind: 'page', page: 4 } },
    { material_id: 'ppt', location: { kind: 'slide', slide: 2 } },
  ]
  expect(pagesFromEvidence(ev, [{ id: 'pdf_c', kind: 'PDF' }, { id: 'ppt', kind: 'PPTX' }, { id: 'v', kind: 'VIDEO' }]))
    .toEqual([{ material_id: 'pdf_c', page: 4 }, { material_id: 'ppt', page: 2 }])
  expect(droppedNote(0)).toBeNull()
  expect(progressText({ status: 'QUEUED' })).toBe('Sırada bekliyor')
})
