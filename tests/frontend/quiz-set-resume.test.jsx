import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CourseQuiz from '../../src/pages/CourseQuiz'
import { api } from '../../src/api/endpoints'

vi.mock('../../src/api/endpoints')
vi.mock('../../src/app/store', () => ({ useApp: () => ({ navigate: vi.fn(), takeIntent: () => null }) }))

const question = (id, text, answered) => ({ id, topic: 't', kind: 'OPEN', question: text, options: [], available: true, answered })
const set = (first) => ({ id: 's1', type: 'quiz_set', topic: 't', status: 'READY', requested: 2, produced: 2, failures: [],
  questions: [question('q1', 'Birinci soru?', first), question('q2', 'İkinci soru?', false)] })

beforeEach(() => {
  vi.resetAllMocks()
  api.courses.mockResolvedValue([])
  api.knowledgeMaterials.mockResolvedValue({ materials: [] })
  api.examStyles.mockResolvedValue([])
  api.quizzes.mockResolvedValue([{ id: 'q1', preview: 'Birinci soru?', topic: 't', kind: 'OPEN', status: 'ANSWERED' }])
  api.quizSets.mockResolvedValue([{ id: 's1', name: 'Karışık soru seti 1', status: 'READY', total: 2, answered: 1, quiz_ids: ['q1', 'q2'] }])
  api.quizSet.mockResolvedValue(set(true))
  api.restartQuizSet.mockResolvedValue(set(false))
})

test('a set is one row, opens where the student stopped, and can be started again', async () => {
  const user = userEvent.setup()
  render(<CourseQuiz courseId="c" />)
  await user.click(await screen.findByText('Karışık soru seti 1'))
  expect(await screen.findByText('İkinci soru?')).toBeInTheDocument()
  expect(screen.queryByText('Birinci soru?')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Karışık soru seti 1: yeniden başlat' }))
  expect(api.restartQuizSet).toHaveBeenCalledWith('c', 's1')
  expect(await screen.findByText('Birinci soru?')).toBeInTheDocument()
})
