import { useEffect, useRef, useState } from 'react'
import { api } from '../api/endpoints'
import { validateVideoFile, videoErrorText } from '../lib/video'
import { mb, useLimits } from '../lib/limits'
import { UploadSimple } from '@phosphor-icons/react'
import { Btn, TextLink } from './ui'

/** Materyaller ekranındaki video kutusu: sürükle-bırak, dosya seçme ve bağlantıdan ekleme. */
export default function VideoAdd({ courseId, onOpenVideos }) {
  const limits = useLimits()
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState('') // '' | 'file' | 'link'
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [added, setAdded] = useState(false)
  const input = useRef(null)
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), [courseId])

  async function send(kind, request) {
    setBusy(kind); setError(''); setAdded(false)
    try { await request(); setAdded(true); if (kind === 'link') setLink('') }
    catch (e) { if (e.name !== 'AbortError') setError(videoErrorText(e)) }
    finally { setBusy('') }
  }
  function upload(file) {
    if (!file || busy) return
    const invalid = validateVideoFile(file, limits.video_bytes)
    if (invalid) { setError(invalid); setAdded(false); return }
    send('file', () => api.uploadVideo(courseId, file))
  }
  function importLink(e) {
    e.preventDefault()
    if (!link.trim() || busy) return
    abort.current = new AbortController()
    send('link', () => api.importVideoLink(courseId, link.trim(), abort.current.signal))
  }

  return (
    <div
      data-videozone
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false) }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]) }}
      className={`rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors duration-200 ${drag ? 'border-accent bg-accent-tint' : 'border-ink-3/50 bg-ink/[0.04]'}`}
    >
      <UploadSimple size={32} aria-hidden className={`mx-auto mb-2 ${drag ? 'text-accent' : 'text-ink-3'}`} />
      <p className="m-0 text-[16px] font-medium text-ink">{drag ? 'Bırak, yükleyelim' : 'Videoyu buraya sürükleyip bırak'}</p>
      <p className="m-0 mt-1 text-[14px] text-ink-3">MP4 / WebM (en fazla {mb(limits.video_bytes)}). Videolar yalnızca sana açıktır.</p>
      <div className="mt-4">
        <Btn variant="soft" size="sm" disabled={Boolean(busy)} onClick={() => input.current?.click()}>{busy === 'file' ? 'Video yükleniyor…' : 'Video seç'}</Btn>
        <input ref={input} type="file" accept=".mp4,.webm,video/mp4,video/webm" className="sr-only" aria-label="Video seç"
          onChange={(e) => { upload(e.target.files[0]); e.target.value = '' }} />
      </div>
      <form onSubmit={importLink} className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <input type="url" required maxLength={2048} value={link} disabled={busy === 'link'} onChange={(e) => setLink(e.target.value)}
          aria-label="YouTube veya Drive bağlantısı" placeholder="YouTube veya Drive bağlantısı"
          className="h-9 min-w-0 flex-1 rounded-[10px] bg-sheet px-2.5 text-[14px] text-ink shadow-[0_0_0_1px_var(--color-line)]" />
        <Btn type="submit" variant="soft" size="sm" disabled={Boolean(busy) || !link.trim()}>{busy === 'link' ? 'Video alınıyor…' : 'Bağlantıdan ekle'}</Btn>
      </form>
      {busy === 'link' && <p role="status" className="m-0 mt-2 text-[14px] text-ink-2">Video indiriliyor; üç dakika kadar sürebilir. Bu sayfayı açık tut.</p>}
      {error && <p role="alert" className="m-0 mt-3 text-[14px] text-kopuk">{error}</p>}
      {added && <p role="status" className="m-0 mt-3 text-[14px] text-ink-2">Video eklendi, hazırlanıyor. Aşağıdaki bağlantıdan izleyebilirsin.</p>}
      <p className="m-0 mt-3 text-[14px]"><TextLink onClick={onOpenVideos}>Videolarımı gör</TextLink></p>
    </div>
  )
}
