import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FilmSlate, X } from '@phosphor-icons/react'
import { api } from '../api/endpoints'
import { useLessonVideo } from '../hooks/useLessonVideo'
import { recallFigure } from '../lib/region'
import { NOTE_ALWAYS, STAGES, activeChapter, clock, droppedNote, pageChapters, progressText, unavailableText } from '../lib/lesson-video'

// Narrated lesson video: the button starts a server job; the dialog shows its steps (the server's own
// counter, no percentage or time estimate), then the video with chapters. Every sentence of the narration
// was checked against its source page on the server; the dialog only says so, it never scores anything.

const VOICE_LABEL = { standard: 'Standart ses', 'ahenk-cep': 'Ahenk Cep sesi' }

const statusCache = new Map() // courseId -> { at, value }
const STATUS_TTL_MS = 60_000

export function useLessonVideoStatus(courseId) {
  const [status, setStatus] = useState(() => {
    const hit = statusCache.get(courseId)
    return hit && Date.now() - hit.at < STATUS_TTL_MS ? hit.value : null
  })
  useEffect(() => {
    const hit = statusCache.get(courseId)
    if (hit && Date.now() - hit.at < STATUS_TTL_MS) { setStatus(hit.value); return undefined }
    const abort = new AbortController()
    Promise.resolve(api.lessonVideoStatus(courseId, abort.signal))
      .then((value) => { statusCache.set(courseId, { at: Date.now(), value }); setStatus(value || { available: false, reasons: ['AI_SERVICE_UNREACHABLE'] }) })
      .catch((e) => { if (e?.name !== 'AbortError') setStatus({ available: false, reasons: ['AI_SERVICE_UNREACHABLE'] }) })
    return () => abort.abort()
  }, [courseId])
  return status
}

/** Tests only. */
export const clearLessonVideoStatus = () => statusCache.clear()

function Steps({ job }) {
  const current = Math.max(1, job?.step || 1)
  return (
    <div className="lv-steps">
      <p className="lv-counter" role="status" aria-live="polite">{progressText(job) || 'Başlatılıyor…'}</p>
      <ol aria-label="Hazırlık adımları">
        {STAGES.map((s, i) => (
          <li key={s.id} aria-current={job && i + 1 === current && job.status !== 'QUEUED' ? 'step' : undefined} data-done={job && i + 1 < current ? 'true' : undefined}>
            <span className="lv-step-no">{i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
    </div>
  )
}

function Chapters({ chapters, currentMs, onSeek, onOpenPage }) {
  const list = useRef(null)
  const active = activeChapter(chapters, currentMs)
  // Up/Down move between chapters; Enter/Space press the focused button as usual.
  function onKeyDown(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const buttons = [...list.current.querySelectorAll('button[data-seek]')]
    const at = buttons.indexOf(document.activeElement)
    if (at < 0) return
    e.preventDefault()
    buttons[Math.min(buttons.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))].focus()
  }
  return (
    <ol className="lv-chapters" aria-label="Bölümler" ref={list} onKeyDown={onKeyDown}>
      {chapters.map((c, i) => (
        <li key={c.scene} data-active={i === active ? 'true' : undefined}>
          <button type="button" data-seek className="lv-chapter" aria-current={i === active ? 'true' : undefined} onClick={() => onSeek(c.startMs)}>
            <span className="lv-chapter-label">{c.label}</span>
            <span className="lv-chapter-time">{clock(c.startMs)}</span>
            {i === active && <span className="board-badge">Şimdi</span>}
          </button>
          {c.lineText && <p className="lv-chapter-line" title="Bu bölümde vurgulanan satır">“{c.lineText}”</p>}
          {onOpenPage && <button type="button" className="product-link" onClick={() => onOpenPage(c)}>Kaynak sayfayı aç</button>}
        </li>
      ))}
    </ol>
  )
}

function Player({ job, chapters, startAt, onOpenPage }) {
  const video = useRef(null)
  const [ms, setMs] = useState(0)
  const marks = useMemo(() => pageChapters(chapters), [chapters])
  const seek = useCallback((t) => {
    if (!video.current) return
    video.current.currentTime = t / 1000
    video.current.play?.().catch(() => {})
  }, [])
  const dropped = droppedNote(job.result?.dropped || 0)
  return (
    <div className="lv-player">
      <video
        ref={video} controls preload="metadata" aria-label="Anlatımlı ders videosu" src={job.urls.file}
        onTimeUpdate={(e) => setMs(Math.round(e.currentTarget.currentTime * 1000))}
        onLoadedMetadata={(e) => { if (startAt) e.currentTarget.currentTime = startAt / 1000 }}
      >
        <track kind="captions" src={job.urls.captions} srcLang={job.result?.voiceLang || 'tr'} label="Altyazı" default />
      </video>
      <p className="lv-note">{NOTE_ALWAYS}</p>
      {dropped && <p className="lv-note" data-dropped>{dropped}</p>}
      {marks.length > 0 && <Chapters chapters={marks} currentMs={ms} onSeek={seek} onOpenPage={onOpenPage} />}
    </div>
  )
}

function Recorded({ videos, page, onPick }) {
  return (
    <div className="lv-recorded">
      <p className="lv-recorded-head"><span className="board-badge">Kayıtlı eşleşme</span> Bu sayfa için hazır anlatımlı videolar</p>
      <ul>
        {videos.map((v) => {
          const mark = (v.result?.marks || []).find((m) => m.page === page) || (v.result?.marks || [])[0]
          return (
            <li key={v.jobId}>
              <button type="button" className="lv-chapter" onClick={() => onPick(v, mark?.start_ms || 0)}>
                <span className="lv-chapter-label">{(v.result?.pages || []).map((p) => p.label).join(' · ') || 'Anlatımlı video'}</span>
                <span className="lv-chapter-time">{mark ? `videoda ${clock(mark.start_ms)}` : clock(v.result?.durationMs)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const when = (ms) => new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

function pagesName(pages = []) {
  const labels = [...new Set(pages.map((p) => p.label))]
  return !labels.length ? 'Anlatımlı video' : labels.length === 1 ? labels[0] : `${labels[0]} (+${labels.length - 1} sayfa)`
}

/** "Videolarım": every finished video the student has made in this course, newest first. */
export function MyVideos({ courseId, onOpenPage }) {
  const lv = useLessonVideo(courseId)
  const [open, setOpen] = useState(null) // null | 'list' | 'job'
  const [videos, setVideos] = useState(null)
  const [error, setError] = useState('')
  async function show() {
    setOpen('list')
    setError('')
    try {
      const data = await api.allLessonVideos(courseId)
      setVideos(data?.videos || [])
      if (data && data.available === false) setError('Video servisine şu anda ulaşılamıyor.')
    } catch (e) {
      setError(e?.message || 'Videolar yüklenemedi.')
    }
  }
  function close() { setOpen(null) }
  return (
    <span className="lv-controls lv-tile">
      <button type="button" className="tool-tile" onClick={show}>
        <strong>Videolarım</strong>
        <span>Daha önce ürettiğin videoları aç</span>
      </button>
      {open && (
        <Dialog title={open === 'list' ? 'Videolarım' : 'Anlatımlı ders videosu'} onClose={close}>
          {open === 'list' && (
            <div className="lv-recorded lv-mine">
              {error ? <p role="alert">{error}</p> : !videos ? <p role="status">Yükleniyor…</p> : !videos.length ? <p>Bu derste henüz video üretmedin.</p> : (
                <ul>
                  {videos.map((v) => (
                    <li key={v.jobId}>
                      <button type="button" className="lv-chapter" onClick={() => { setOpen('job'); lv.resume(v.jobId) }}>
                        <span className="lv-chapter-label">{pagesName(v.result?.pages)}</span>
                        <span className="lv-chapter-time">{when(v.createdAt)} · {clock(v.result?.durationMs)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {open === 'job' && lv.phase === 'failed' && <p role="alert">{lv.error}</p>}
          {open === 'job' && lv.phase !== 'failed' && (lv.phase === 'ready' && lv.job?.urls
            ? <Player key={lv.job.jobId} job={lv.job} chapters={lv.chapters} startAt={0} onOpenPage={onOpenPage ? (c) => { close(); onOpenPage(c) } : null} />
            : <p role="status">Video açılıyor…</p>)}
        </Dialog>
      )}
    </span>
  )
}

function Dialog({ title, onClose, children }) {
  const id = useId()
  const box = useRef(null)
  useEffect(() => {
    const back = document.activeElement
    box.current?.querySelector('[data-autofocus]')?.focus()
    return () => back?.focus?.()
  }, [])
  function onKeyDown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
    if (e.key !== 'Tab') return
    const items = [...box.current.querySelectorAll('button, video, a[href], [tabindex="0"]')].filter((x) => !x.disabled)
    if (!items.length) return
    const first = items[0], last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  const slot = typeof document !== 'undefined' ? document.getElementById('center-panel-slot') : null
  return createPortal(
    <div className={`lv-backdrop${slot ? ' lv-in-center' : ''}`} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="lv-dialog" role="dialog" aria-modal="true" aria-labelledby={id} ref={box} onKeyDown={onKeyDown}>
        <header>
          <h2 id={id}>{title}</h2>
          <button type="button" className="board-control" data-autofocus aria-label="Kapat" onClick={onClose}><X size={14} weight="bold" aria-hidden /></button>
        </header>
        {children}
      </div>
    </div>,
    slot || document.body,
  )
}

/**
 * The "Video olarak anlat" button (+ "Hazır videolar" when this page already has recorded ones).
 * pages: up to three { material_id, page }; question / answerText only focus the narration, they are not evidence.
 */
export default function LessonVideoControls({ courseId, pages, question = '', answerText = '', lang, onOpenPage, className = '', tile = false }) {
  const status = useLessonVideoStatus(courseId)
  const lv = useLessonVideo(courseId)
  const [open, setOpen] = useState(null) // null | 'job' | 'recorded'
  const [recorded, setRecorded] = useState([])
  const [startAt, setStartAt] = useState(0)
  const [voice, setVoice] = useState('')
  const [voiceError, setVoiceError] = useState('')
  const voices = (status?.voices || []).filter((v) => v.available && (!v.langs?.length || v.langs.includes(lang || 'tr')))
  const chosen = voices.some((v) => v.id === voice) ? voice : ''
  async function preview() {
    setVoiceError('')
    try {
      const sample = await api.lessonVoicePreview(courseId, chosen || voices[0].id, lang)
      await new Audio(sample.url).play()
    } catch (e) { setVoiceError(e?.message || 'Ses örneği çalınamadı.') }
  }
  const first = pages?.[0]
  const reason = !pages?.length ? 'Anlatılacak bir kaynak sayfa yok.' : status === null ? 'Kontrol ediliyor…' : unavailableText(status)
  const disabled = Boolean(reason)
  const pageKey = first ? `${first.material_id}:${first.page}` : ''

  useEffect(() => {
    if (!first || !status?.available) { setRecorded([]); return undefined }
    const abort = new AbortController()
    Promise.resolve(api.lessonVideos(courseId, first.material_id, first.page, abort.signal))
      .then((r) => setRecorded(r?.videos || []))
      .catch(() => setRecorded([]))
    return () => abort.abort()
  }, [courseId, pageKey, status?.available, lv.phase === 'ready'])  // eslint-disable-line react-hooks/exhaustive-deps

  function begin() {
    setStartAt(0)
    setOpen('job')
    const figure = recallFigure(question)
    lv.start({ pages, question: question.slice(0, 500), ...(figure ? { figure } : {}), answer_text: answerText.slice(0, 3000), ...(lang ? { lang } : {}), ...(chosen ? { voice: chosen } : {}) })
  }
  function close() { setOpen(null); if (lv.phase === 'failed') lv.reset() }
  function pick(video, mark) {
    setStartAt(mark)
    setOpen('job')
    lv.resume(video.jobId)
  }
  const title = open === 'recorded' ? 'Hazır anlatımlı videolar' : lv.phase === 'ready' ? 'Anlatımlı ders videosu' : lv.phase === 'failed' ? 'Video hazırlanamadı' : 'Video hazırlanıyor'

  return (
    <span className={`lv-controls ${tile ? 'lv-tile' : ''} ${className}`}>
      <button type="button" className={tile ? 'tool-tile' : 'board-control'} disabled={disabled} title={reason || 'Bu sayfaları kaynaktan sesli ve altyazılı bir videoya çevir'} onClick={begin}>
        {tile ? (
          <>
            <strong>Video olarak anlat</strong>
            <span>{reason || 'Açık sayfayı sesli, altyazılı videoya çevir'}</span>
          </>
        ) : (
          <>
            <FilmSlate size={14} weight="bold" aria-hidden />
            Video olarak anlat
          </>
        )}
      </button>
      {!disabled && voices.length > 1 && (
        <span className="lv-voice">
          <select aria-label="Video sesi" className="board-control" value={chosen} onChange={(e) => setVoice(e.target.value)}>
            <option value="">Ses: varsayılan</option>
            {voices.map((v) => <option key={v.id} value={v.id}>{VOICE_LABEL[v.id] || v.id}</option>)}
          </select>
          <button type="button" className="board-control" onClick={preview}>Sesi dinle</button>
          <span className="lv-note">Yapay zekâ sesi</span>
          {voiceError && <span role="alert" className="lv-note">{voiceError}</span>}
        </span>
      )}
      {recorded.length > 0 && (
        <button type="button" className="board-control" onClick={() => setOpen('recorded')}>
          Hazır videolar <span className="board-badge">{recorded.length}</span>
        </button>
      )}
      {open && (
        <Dialog title={title} onClose={close}>
          {open === 'recorded' && <Recorded videos={recorded} page={first?.page} onPick={pick} />}
          {open === 'job' && lv.phase === 'working' && (
            <>
              <Steps job={lv.job} />
              <p className="lv-note">Pencereyi kapatırsan hazırlık sunucuda sürer; aynı düğmeye tekrar basınca hazır video hemen açılır.</p>
            </>
          )}
          {open === 'job' && lv.phase === 'failed' && (
            <div role="alert" className="lv-failed">
              <p>{lv.error}</p>
              <button type="button" className="board-control" onClick={begin}>Yeniden dene</button>
            </div>
          )}
          {open === 'job' && lv.phase === 'ready' && lv.job?.urls && (
            <Player key={lv.job.jobId} job={lv.job} chapters={lv.chapters} startAt={startAt} onOpenPage={onOpenPage ? (c) => { close(); onOpenPage(c) } : null} />
          )}
        </Dialog>
      )}
    </span>
  )
}
