import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CourseQuiz from '../../src/pages/CourseQuiz'
import { filterHistory, historyLabel, summarizeHistory } from '../../src/lib/quiz-history'
import { api } from '../../src/api/endpoints'

vi.mock('../../src/api/endpoints')
vi.mock('../../src/app/store', () => ({ useApp: () => ({ navigate: vi.fn(), takeIntent: () => null }) }))

const items = [
  { id: 'a', kind: 'MULTIPLE_CHOICE', topic: 'BFS kuyruğu', status: 'ANSWERED', latest_outcome: 'CORRECT', attempt_count: 2 },
  { id: 'b', kind: 'SHORT_ANSWER', topic: 'DFS yığını', status: 'ANSWERED', latest_outcome: 'REVIEW_SOURCE', attempt_count: 1 },
  { id: 'c', kind: 'CLOZE', topic: 'Dijkstra', status: 'UNANSWERED', latest_outcome: null, attempt_count: 0 },
]

beforeEach(() => {
  vi.resetAllMocks()
  api.courses.mockResolvedValue([{ id: 'c', name: 'Algoritma' }])
  api.knowledgeMaterials.mockResolvedValue({ materials: [] })
  api.quizzes.mockResolvedValue(items)
  api.examStyles.mockResolvedValue([])
})

test('labels separate unanswered questions from answered ones', () => {
  expect(historyLabel(items[0])).toBe('Doğru')
  expect(historyLabel(items[1])).toBe('Kaynağı incele')
  expect(historyLabel(items[2])).toBe('Yanıt bekliyor')
  expect(historyLabel({ status: 'ANSWERED', latest_outcome: 'UNKNOWN' })).toBe('Yanıtlandı')
})

test('filters and summary count only what the server reports', () => {
  expect(summarizeHistory(items)).toEqual({ total: 3, answered: 2, unanswered: 1, correct: 1 })
  expect(filterHistory(items, 'unanswered').map((i) => i.id)).toEqual(['c'])
  expect(filterHistory(items, 'answered').map((i) => i.id)).toEqual(['a', 'b'])
  expect(filterHistory(items, 'all')).toHaveLength(3)
})

test('practice page shows the summary and filters the history list', async () => {
  const user = userEvent.setup()
  render(<CourseQuiz courseId="c" />)
  await screen.findByText('3 soru · 2 yanıtlandı · 1 yanıt bekliyor')
  const list = () => [...document.querySelectorAll('.resume-item')]
  expect(list().map((b) => b.textContent)).toEqual([
    expect.stringContaining('Doğru'), expect.stringContaining('Kaynağı incele'), expect.stringContaining('Yanıt bekliyor'),
  ])
  const group = screen.getByRole('group', { name: 'Alıştırma filtresi' })
  await user.click(within(group).getByRole('button', { name: 'Yanıt bekleyen' }))
  expect(list().map((b) => b.textContent)).toEqual([expect.stringContaining('Dijkstra')])
  expect(within(group).getByRole('button', { name: 'Yanıt bekleyen' })).toHaveAttribute('aria-pressed', 'true')
})

test('a row shows the question text and its status, with the topic under it', async () => {
  api.quizzes.mockResolvedValue([{ ...items[0], preview: 'Which layer routes packets between hosts?' }])
  render(<CourseQuiz courseId="c" />)
  const row = (await screen.findByText('Which layer routes packets between hosts?')).closest('.resume-item')
  expect(row).toHaveTextContent('BFS kuyruğu')
  expect(row).toHaveTextContent('Doğru')
})

test('one question is deleted only after "Evet, sil", and the list is read again', async () => {
  const user = userEvent.setup()
  api.quizzes.mockResolvedValueOnce(items).mockResolvedValue(items.slice(1))
  api.deleteQuiz.mockResolvedValue({ deleted: 1 })
  render(<CourseQuiz courseId="c" />)
  await screen.findByText('3 soru · 2 yanıtlandı · 1 yanıt bekliyor')
  await user.click(screen.getByRole('button', { name: 'BFS kuyruğu alıştırmasını sil' }))
  expect(api.deleteQuiz).not.toHaveBeenCalled()
  expect(screen.getByText(/Öğrenme Analizi'nden de kalkar/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Evet, sil' }))
  expect(api.deleteQuiz).toHaveBeenCalledWith('c', 'a')
  await screen.findByText('2 soru · 1 yanıtlandı · 1 yanıt bekliyor')
  expect(screen.queryByText('BFS kuyruğu')).toBeNull()
})

test('"Vazgeç" deletes nothing', async () => {
  const user = userEvent.setup()
  render(<CourseQuiz courseId="c" />)
  await screen.findByText('3 soru · 2 yanıtlandı · 1 yanıt bekliyor')
  await user.click(screen.getByRole('button', { name: 'DFS yığını alıştırmasını sil' }))
  await user.click(screen.getByRole('button', { name: 'Vazgeç' }))
  expect(api.deleteQuiz).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'DFS yığını alıştırmasını sil' })).toBeInTheDocument()
})

test('the list can be cleared by status, with the count and a confirmation first', async () => {
  const user = userEvent.setup()
  api.quizzes.mockResolvedValueOnce(items).mockResolvedValue([])
  api.deleteQuizzes.mockResolvedValue({ deleted: 2 })
  render(<CourseQuiz courseId="c" />)
  await screen.findByText('3 soru · 2 yanıtlandı · 1 yanıt bekliyor')
  await user.click(screen.getByText('Listeyi temizle'))
  await user.click(screen.getByRole('button', { name: 'Yanıtlananları sil (2)' }))
  expect(screen.getByText(/2 alıştırma silinecek/)).toBeInTheDocument()
  expect(api.deleteQuizzes).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Evet, sil' }))
  expect(api.deleteQuizzes).toHaveBeenCalledWith('c', 'answered')
})
