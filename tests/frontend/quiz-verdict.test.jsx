import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CourseQuiz from '../../src/pages/CourseQuiz'
import { api } from '../../src/api/endpoints'

vi.mock('../../src/api/endpoints')
vi.mock('../../src/app/store', () => ({ useApp: () => ({ navigate: vi.fn(), takeIntent: () => null }) }))

const quiz = {
  id: 'q1', kind: 'TRUE_FALSE', topic: 'layer', question: 'The transport layer uses network layer services.',
  options: ['True', 'False'],
}
const base = { message: 'Yanıt, cevap anahtarıyla uyumlu.', expected: 'True', quote: 'using services of network layer', source: {} }

beforeEach(() => {
  vi.resetAllMocks()
  api.courses.mockResolvedValue([{ id: 'c', name: 'Ağlar' }])
  api.knowledgeMaterials.mockResolvedValue({ materials: [] })
  api.quizzes.mockResolvedValue([{ id: 'q1', kind: 'TRUE_FALSE', topic: 'layer', status: 'UNANSWERED', preview: quiz.question }])
  api.examStyles.mockResolvedValue([])
  api.quiz.mockResolvedValue(quiz)
})

async function answer(user, option) {
  render(<CourseQuiz courseId="c" />)
  await user.click(await screen.findByText(quiz.question, { selector: 'strong' }))
  await user.click(await screen.findByRole('radio', { name: option }))
  await user.click(screen.getByRole('button', { name: 'Yanıtı değerlendir' }))
}

test('a right answer says DOĞRU and the chosen option turns green', async () => {
  const user = userEvent.setup()
  api.answerQuiz.mockResolvedValue({ ...base, score: 1 })
  await answer(user, 'True')
  expect(await screen.findByText('DOĞRU')).toBeInTheDocument()
  const chosen = screen.getByRole('radio', { name: /True/ }).closest('label')
  expect(chosen).toHaveClass('correct')
  expect(chosen).toHaveTextContent('✓ Doğru')
  expect(screen.getByText('Cevap anahtarıyla eşleşti')).toBeInTheDocument()
})

test('a wrong choice says YANLIŞ, turns red, and the key option is outlined', async () => {
  const user = userEvent.setup()
  api.answerQuiz.mockResolvedValue({ ...base, score: 0, message: 'Kaynağı tekrar incele.' })
  await answer(user, 'False')
  expect(await screen.findByText('YANLIŞ')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /False/ }).closest('label')).toHaveClass('wrong')
  const key = screen.getByRole('radio', { name: /True/ }).closest('label')
  expect(key).toHaveClass('key')
  expect(key).toHaveTextContent('Doğru cevap')
})

test('an answer that is not graded shows no verdict and no colours', async () => {
  const user = userEvent.setup()
  api.answerQuiz.mockResolvedValue({ ...base, score: null, expected: null })
  await answer(user, 'True')
  expect(await screen.findByText('Yanıtın kaydedildi')).toBeInTheDocument()
  expect(screen.queryByText('DOĞRU')).toBeNull()
  expect(screen.queryByText('YANLIŞ')).toBeNull()
  expect(screen.getByRole('radio', { name: /True/ }).closest('label')).not.toHaveClass('correct')
})

test('after answering, the source and its page are named above the quote', async () => {
  const user = userEvent.setup()
  api.answerQuiz.mockResolvedValue({ ...base, score: 0, source: { title: 'Ağ notu', location: { kind: 'page', page: 7 } } })
  await answer(user, 'False')
  expect(await screen.findByText('Kaynak: Ağ notu · Sayfa 7')).toBeInTheDocument()
})

test('an open answer is compared by the student: source sentences with marks, no verdict', async () => {
  const user = userEvent.setup()
  api.answerQuiz.mockResolvedValue({ ...base, id: 'a1', score: null, expected: null, key_points: [{ text: 'Birinci kaynak cümlesi.', main: true }, { text: 'İkinci kaynak cümlesi.', main: false }] })
  await answer(user, 'True')
  const first = await screen.findByRole('group', { name: '1. cümle için işaretin' })
  expect(screen.getByRole('group', { name: '2. cümle için işaretin' })).toBeInTheDocument()
  const said = within(first).getByRole('button', { name: 'Söyledim' })
  await user.click(said)
  expect(said).toHaveAttribute('aria-pressed', 'true')
  await user.click(within(first).getByRole('button', { name: 'Eksik kaldı' }))
  expect(said).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByText(base.quote)).toBeNull()
  expect(screen.queryByText('DOĞRU')).toBeNull()
})

test('a question from outside the written topic says so before it is answered', async () => {
  const user = userEvent.setup()
  api.quiz.mockResolvedValue({ ...quiz, topic_note: 'Bu sorunun dayandığı cümlenin çevresinde “taşıma” geçmiyor.' })
  render(<CourseQuiz courseId="c" />)
  await user.click(await screen.findByText(quiz.question, { selector: 'strong' }))
  expect(await screen.findByRole('note')).toHaveTextContent('“taşıma” geçmiyor')
})
