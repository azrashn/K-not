import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MyVideos } from '../../src/components/LessonVideo'
import { api } from '../../src/api/endpoints'

test('the videos made earlier in a course are listed', async () => {
  vi.spyOn(api, 'allLessonVideos').mockResolvedValue({ available: true, videos: [
    { jobId: 'a', status: 'READY', createdAt: 1766455302000, result: { durationMs: 65000, pages: [{ label: 'Türev · s.2' }] } },
  ] })
  render(<MyVideos courseId="c1" />)
  fireEvent.click(screen.getByRole('button', { name: /Videolarım/ }))
  expect(await screen.findByText('Türev · s.2')).toBeInTheDocument()
  expect(api.allLessonVideos).toHaveBeenCalledWith('c1')
})
