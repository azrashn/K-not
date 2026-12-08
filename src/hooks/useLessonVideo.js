import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/endpoints'
import { errorText } from '../api/messages'

const POLL_MS = 2500
// The server words its own limit messages in Turkish ("Hazırlanan bir videon var…"); other errors use the shared text.
const messageOf = (e) => (e?.code === 'RATE_LIMITED' && e.message ? e.message : errorText(e))

/**
 * Create one lesson video and follow its job until it is ready or failed. The job lives on the server (disk),
 * so closing the dialog only stops listening; `resume(jobId)` listens again.
 * state: idle | working | ready | failed
 */
export function useLessonVideo(courseId, { pollMs = POLL_MS } = {}) {
  const [state, setState] = useState({ phase: 'idle', job: null, chapters: [], error: '' })
  const abort = useRef(null)
  const timer = useRef(null)
  const run = useRef(0)

  const stop = useCallback(() => {
    run.current += 1
    clearTimeout(timer.current)
    abort.current?.abort()
  }, [])
  useEffect(() => stop, [stop])

  const follow = useCallback((jobId, token) => {
    const tick = async () => {
      if (token !== run.current) return
      abort.current = new AbortController()
      try {
        const job = await api.lessonVideo(courseId, jobId, abort.current.signal)
        if (token !== run.current) return
        if (job.status === 'READY') {
          const { chapters } = await api.lessonVideoChapters(courseId, jobId, abort.current.signal)
          if (token === run.current) setState({ phase: 'ready', job, chapters, error: '' })
        } else if (job.status === 'FAILED') {
          setState({ phase: 'failed', job, chapters: [], error: job.message || 'Video hazırlanamadı.' })
        } else {
          setState({ phase: 'working', job, chapters: [], error: '' })
          timer.current = setTimeout(tick, pollMs)
        }
      } catch (e) {
        if (e?.name === 'AbortError' || token !== run.current) return
        setState({ phase: 'failed', job: null, chapters: [], error: messageOf(e) })
      }
    }
    tick()
  }, [courseId, pollMs])

  const start = useCallback(async (request) => {
    stop()
    const token = run.current
    setState({ phase: 'working', job: null, chapters: [], error: '' })
    try {
      const { jobId } = await api.createLessonVideo(courseId, request)
      if (token === run.current) follow(jobId, token)
    } catch (e) {
      if (token === run.current) setState({ phase: 'failed', job: null, chapters: [], error: messageOf(e) })
    }
  }, [courseId, follow, stop])

  const resume = useCallback((jobId) => {
    stop()
    setState({ phase: 'working', job: null, chapters: [], error: '' })
    follow(jobId, run.current)
  }, [follow, stop])

  const reset = useCallback(() => { stop(); setState({ phase: 'idle', job: null, chapters: [], error: '' }) }, [stop])
  return { ...state, start, resume, reset }
}
