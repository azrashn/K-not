import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/endpoints'
import { useApp } from '../app/store'
import { Btn, PageFrame } from '../components/ui'
import { MobileBar } from '../components/PageBits'
import { validateVideoFile, videoTime, videoErrorText as errorText } from '../lib/video'
import { mb, useLimits } from '../lib/limits'
import TranscriptChunk from '../components/TranscriptChunk'
import { useVideoProgress } from '../hooks/useVideoProgress'
const StepBoard = lazy(() => import('../components/board/StepBoard'))
import { hasSteps } from '../lib/board/content'

const STATES = { pending: 'Sırada', queued: 'Sırada', fetching: 'Video okunuyor', sampling: 'Kareler çıkarılıyor',
  embedding: 'Ses ve görseller hazırlanıyor', indexed: 'Hazır', failed: 'İşlenemedi', skipped: 'Daha önce işlendi' }

function FrameImage({ courseId, videoId, index }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    const abort = new AbortController()
    let objectUrl
    api.videoFrame(courseId, videoId, index, abort.signal).then(blob => {
      if (!abort.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) }
    }).catch(() => {})
    return () => { abort.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [courseId, videoId, index])
  return url ? <img src={url} alt="Videodan kaynak karesi" className="aspect-video w-full object-contain" />
    : <span className="block aspect-video bg-ink/[0.04]" aria-label="Kare yükleniyor" />
}

export default function Videos({ courseId }) {
  const { navigate } = useApp()
  const limits = useLimits()
  const [videos, setVideos] = useState([])
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [drag, setDrag] = useState(false)
  const [link, setLink] = useState('')
  const [importing, setImporting] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [notice, setNotice] = useState('')
  const listVersion = useRef(0)
  const linkAbort = useRef(null)
  const [fileUrl, setFileUrl] = useState(null)
  const [mediaLoading, setMediaLoading] = useState(false)
  const [chunks, setChunks] = useState([])
  const [stale, setStale] = useState([])
  const [frames, setFrames] = useState([])
  const [showAll, setShowAll] = useState(false)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState(null)
  const [asking, setAsking] = useState(false)
  const [time, setTime] = useState(0)
  const input = useRef(null), player = useRef(null), askAbort = useRef(null), pendingSeek = useRef(null)
  const active = videos.find(v => v.id === selected)
  useEffect(() => () => linkAbort.current?.abort(), [courseId])
  const ready = active?.status === 'indexed'
  const watch = useVideoProgress(courseId, selected, ready, player)
  const refresh = useCallback(async (signal) => {
    const version = listVersion.current
    try {
      const result = await api.videos(courseId, signal)
      if (signal?.aborted || version !== listVersion.current) return
      setVideos(result.videos)
      setSelected(old => result.videos.some(v => v.id === old) ? old : result.videos[0]?.id ?? null)
      setLoadError('')
    } catch (e) { if (e.name !== 'AbortError' && version === listVersion.current) setLoadError(errorText(e)) }
    finally { if (!signal?.aborted) setLoading(false) }
  }, [courseId])
  useEffect(() => {
    const controller = new AbortController()
    refresh(controller.signal)
    const timer = setInterval(() => refresh(controller.signal), 3000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [refresh])
  useEffect(() => {
    if (pendingSeek.current?.videoId !== selected) pendingSeek.current = null
    setAnswer(null); setChunks([]); setFrames([]); setFileUrl(null); setQuestion(''); setShowAll(false)
    askAbort.current?.abort(); setAsking(false)
    if (!ready) return
    const controller = new AbortController()
    let url
    setMediaLoading(true)
    Promise.all([api.videoTranscript(courseId, selected, controller.signal), api.videoFrames(courseId, selected, controller.signal)])
      .then(([t, f]) => { if (!controller.signal.aborted) { setChunks(t.chunks); setStale(t.stale_corrections || []); setFrames(f.frames) } })
      .catch(e => { if (e.name !== 'AbortError') setError(errorText(e)) })
    api.videoFile(courseId, selected, controller.signal).then(blob => {
      if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setFileUrl({ videoId: selected, url }) }
    }).catch(e => { if (e.name !== 'AbortError') setError(errorText(e)) })
      .finally(() => { if (!controller.signal.aborted) setMediaLoading(false) })
    return () => { controller.abort(); askAbort.current?.abort(); if (url) URL.revokeObjectURL(url) }
  }, [courseId, selected, ready])
  async function upload(file) {
    const invalid = validateVideoFile(file, limits.video_bytes)
    if (invalid) { setError(invalid); return }
    setUploading(true); setError('')
    try { const row = await api.uploadVideo(courseId, file); setSelected(row.id); await refresh() }
    catch (e) { setError(errorText(e)) }
    finally { setUploading(false) }
  }
  function dropVideo(e) {
    e.preventDefault()
    setDrag(false)
    const file = e.dataTransfer.files[0]
    if (file && !uploading && !importing) upload(file)
  }
  async function ask(e, explainNow = false) {
    e?.preventDefault()
    const text = explainNow ? answer?.question : question.trim()
    const evidenceId = answer?.evidence_id
    if (!text || !ready || asking) return
    const controller = new AbortController()
    askAbort.current = controller
    const position = Math.max(0, Math.round((player.current?.currentTime || 0) * 1000))
    setAsking(true); setError(''); if (!explainNow) setAnswer(null)
    try {
      await watch.flushForQuestion()
      if (controller.signal.aborted) return
      const a = await api.videoAnswer(courseId, selected, text, controller.signal, {
        current_time_ms: position, ...(explainNow ? { explain_now: true, evidence_id: evidenceId } : {}),
      })
      if (!controller.signal.aborted) setAnswer(a)
    }
    catch (e) { if (e.name !== 'AbortError') setError(errorText(e)) }
    finally { if (askAbort.current === controller) setAsking(false) }
  }
  async function importLink(e) {
    e.preventDefault()
    if (!link.trim() || importing || uploading) return
    linkAbort.current = new AbortController()
    setImporting(true); setError('')
    try {
      const row = await api.importVideoLink(courseId, link.trim(), linkAbort.current.signal)
      if (!linkAbort.current.signal.aborted) { setSelected(row.id); setLink(''); await refresh() }
    } catch (e) { if (e.name !== 'AbortError') setError(errorText(e)) }
    finally { setImporting(false) }
  }
  function seek(seconds) {
    pendingSeek.current = { videoId: selected, seconds }
    if (fileUrl?.videoId === selected && player.current?.readyState >= 1) {
      player.current.currentTime = seconds; setTime(seconds)
      pendingSeek.current = null
      player.current.scrollIntoView?.({ block: 'center', behavior: 'auto' })
    }
  }
  async function retry(id) {
    try { await api.retryVideo(courseId, id); await refresh() } catch (e) { setError(errorText(e)) }
  }
  async function removeVideo(video) {
    if (removing) return
    setRemoving(video.id); setError(''); setNotice('')
    try {
      const result = await api.removeVideo(courseId, video.id)
      // Ignore any poll started before deletion. It must not restore the card.
      listVersion.current += 1
      setVideos(old => old.filter(v => v.id !== video.id))
      if (selected === video.id) { askAbort.current?.abort(); setSelected(null) }
      setConfirmRemove(null)
      setNotice(result.shared_asset_retained
        ? 'Video kaldırıldı. Aynı dosyanın başka bir kayıtta kullanılan kopyası korundu.'
        : 'Video, transkript, kareler ve arama kayıtları kalıcı olarak silindi.')
      await refresh()
    } catch (e) { setError(errorText(e)) }
    finally { setRemoving(null) }
  }
  return <PageFrame max="max-w-[90rem]">
    <MobileBar />
    <header className="border-b border-hair py-7">
      <button className="text-[14px] text-accent" onClick={() => navigate(`/dersler/${courseId}/materyaller`)}>← Derse dön</button>
      <div className="mt-4"><h1 className="page-h1">Ders videoları</h1><span className="title-note" aria-hidden>anı yakala</span></div>
      <p className="mt-2 text-sm text-ink-2">Videonu yükle, anlatımda ara, kaynak anına dön. Bu videolar yalnızca sana açıktır.</p>
    </header>
    {(error || loadError) && <div role="alert" className="mt-4 border border-hair p-4 text-sm text-kopuk">{error || loadError} <button onClick={() => { setError(''); refresh() }} className="ml-3 underline">Yenile</button></div>}
    {notice && <p role="status" className="mt-4 border border-hair p-4 text-sm">{notice}</p>}
    <section aria-label="Video ekle" className="pt-6">
      <h2 className="mb-3 text-sm font-medium">Video ekle</h2>
      <div className="grid items-stretch gap-4 md:grid-cols-2">
        <div
          data-dropzone
          onDragOver={e => { e.preventDefault(); setDrag(true) }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false) }}
          onDrop={dropVideo}
          className={`flex min-h-56 flex-col items-center justify-center gap-3 rounded-md border border-dashed p-6 text-center ${drag ? 'border-accent bg-accent-tint' : 'border-ink-3/40'}`}
        >
          <p className="text-sm font-medium">Videoyu buraya sürükleyip bırak</p>
          <p className="text-xs text-ink-3">ya da bilgisayarından seç</p>
          <Btn disabled={uploading || importing} onClick={() => input.current?.click()}>{uploading ? 'Video yükleniyor…' : 'Video yükle'}</Btn>
          <input ref={input} type="file" accept=".mp4,.webm,video/mp4,video/webm" className="sr-only" aria-label="Ders videosu seç"
            onChange={e => { if (e.target.files[0]) upload(e.target.files[0]); e.target.value = '' }} />
          <p className="text-xs text-ink-3">MP4 / WebM · en fazla {mb(limits.video_bytes)}</p>
        </div>
        <form onSubmit={importLink} className="flex flex-col justify-center gap-3 rounded-md border border-hair p-6">
          <label htmlFor="video-link" className="block text-sm font-medium">YouTube veya Drive bağlantısı</label>
          <input id="video-link" type="url" required maxLength={2048} value={link} disabled={importing}
            onChange={e => setLink(e.target.value)} placeholder="https://…"
            aria-describedby="video-link-help" className="w-full min-w-0 border border-hair bg-paper px-2 py-2 text-sm" />
          <p id="video-link-help" className="text-xs leading-relaxed text-ink-3">YouTube videosu veya Drive dosya bağlantısı. Drive paylaşımı “Bağlantıya sahip herkes” olmalı. En fazla {mb(limits.video_bytes)} / 2 saat.</p>
          <div><Btn type="submit" disabled={importing || uploading || !link.trim()}>{importing ? 'Video alınıyor…' : 'Bağlantıdan ekle'}</Btn></div>
          {importing && <p role="status" className="text-xs text-ink-2">Video indiriliyor; üç dakika kadar sürebilir. İşlem bitene kadar bu sayfayı açık tut.</p>}
        </form>
      </div>
    </section>
    <div className="grid gap-6 py-6 xl:grid-cols-[16rem_minmax(0,1fr)]">
      <aside aria-label="Ders video listesi" className="min-w-0">
        {loading && <p role="status">Videolar yükleniyor…</p>}
        {!loading && !videos.length && <p className="text-sm text-ink-2">Henüz video yok. İlk ders videonu yükle.</p>}
        <ul className="space-y-2">
          {videos.map(v => <li key={v.id} data-video-id={v.id} className={`border p-3 ${selected === v.id ? 'border-accent' : 'border-hair'}`}>
            <button onClick={() => setSelected(v.id)} className="w-full text-left" aria-pressed={selected === v.id}>
              <span className="block break-words text-sm font-medium">{v.title}</span>
              <span className="mt-2 block font-mono text-xs text-ink-3">{STATES[v.status] || v.status} {v.frame_count > 0 ? `· ${v.frame_count} kare` : ''}</span>
            </button>
            {v.status === 'failed' && <button onClick={() => retry(v.id)} className="mt-2 text-sm text-accent">Yeniden dene</button>}
            {confirmRemove === v.id ? <div role="group" aria-label={`${v.title} kaldırma onayı`} className="mt-3 border-t border-hair pt-3">
              <p className="text-xs leading-relaxed text-ink-2">Video ve ona bağlı veriler kalıcı olarak silinsin mi? Başka kayıtlarda kullanılan aynı dosya korunur.</p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button disabled={Boolean(removing)} onClick={() => removeVideo(v)} className="border border-hair px-3 py-2 text-xs text-kopuk disabled:opacity-50">{removing === v.id ? 'Siliniyor…' : 'Kalıcı olarak sil'}</button>
                <button disabled={Boolean(removing)} onClick={() => setConfirmRemove(null)} className="px-2 py-2 text-xs text-ink-2">Vazgeç</button>
              </div>
            </div> : <button disabled={Boolean(removing)} onClick={() => setConfirmRemove(v.id)} aria-label={`${v.title} videosunu kaldır`}
              className="mt-3 border border-hair px-3 py-2 text-xs text-ink-2 hover:border-ink-3 disabled:opacity-50">Kaldır</button>}
          </li>)}
        </ul>
      </aside>
      <main className="min-w-0 space-y-6">
        {active && !ready && <section role="status" className="border border-hair p-6">
          <h2 className="font-medium">{STATES[active.status] || 'Video hazırlanıyor'}</h2>
          <p className="mt-2 text-sm text-ink-2">{active.status === 'failed' ? active.error || 'Video işlenemedi. Yeniden deneyebilir veya kaldırabilirsiniz.' : 'Ses, zaman damgalı transkript ve kareler hazırlanıyor. Sayfayı kapatsan da işlem devam eder.'}</p>
          {active.progress != null && active.status !== 'failed' && <progress aria-label="Video işleme aşaması" max="1" value={active.progress} className="mt-4 w-full accent-accent" />}
        </section>}
        {ready && <>
          {active.transcript_note && <p role="status" className="border border-hair p-3 text-sm">{active.transcript_note}</p>}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <section className="min-w-0 border border-hair p-3" aria-label="Video oynatıcı">
              {mediaLoading && <p role="status" className="p-4 text-sm">Video açılıyor…</p>}
              {fileUrl?.videoId === selected && <video key={selected} ref={player} controls preload="metadata" src={fileUrl.url} className="aspect-video w-full bg-black"
                onLoadedMetadata={() => { if (pendingSeek.current?.videoId === selected) seek(pendingSeek.current.seconds) }}
                onTimeUpdate={e => { setTime(e.currentTarget.currentTime); watch.observe() }}
                onPlay={watch.observe} onPlaying={watch.observe} onPause={watch.flush} onEnded={watch.flush}
                onSeeking={watch.reset} onSeeked={watch.seeked}
                onRateChange={watch.reset} onWaiting={watch.reset} aria-label="Ders videosu" />}
              <p className="mt-2 text-xs text-ink-3">Bir transkript satırına veya kareye tıklayarak ilgili zamana git.</p>
              <div aria-label="Video izleme ilerlemesi" className="mt-4 border-t border-hair pt-3">
                {watch.progress ? <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>İzlenen: <strong>%{watch.progress.watched_percent}</strong> · {videoTime(watch.progress.watched_ms / 1000)} / {videoTime(watch.progress.duration_ms / 1000)}</span>
                    <span className="text-ink-3" role="status">{watch.error ? 'Kaydedilemedi' : watch.saving ? 'Kaydediliyor…' : 'İlerleme kayıtlı'}</span>
                  </div>
                  <div className="relative mt-2 h-2 border border-hair bg-paper" role="progressbar" aria-label="İzlenen video oranı" aria-valuenow={watch.progress.watched_percent} aria-valuemin={0} aria-valuemax={100}>
                    {watch.progress.intervals.map(range => <span key={range.start_ms} className="absolute bottom-0 top-0 bg-accent"
                      style={{ left: `${range.start_ms / watch.progress.duration_ms * 100}%`, width: `${(range.end_ms - range.start_ms) / watch.progress.duration_ms * 100}%` }} />)}
                  </div>
                  {(watch.resumeMs ?? watch.progress.position_ms) > 1000 && <button onClick={() => seek((watch.resumeMs ?? watch.progress.position_ms) / 1000)} className="mt-3 text-xs text-accent">{watch.resumeMs != null ? 'İlerletmeden önceki yere dön' : 'Kaldığın yere dön'} · {videoTime((watch.resumeMs ?? watch.progress.position_ms) / 1000)}</button>}
                  <p className="mt-2 text-xs text-ink-3">Atladığın bölümler izlenmiş sayılmaz. Bu kayıt konu hâkimiyetini ölçmez.</p>
                </> : <p className="text-xs text-ink-3">İzleme kaydı hazırlanıyor…</p>}
                {watch.error && <p role="alert" className="mt-2 text-xs text-kopuk">İzleme kaydı: {watch.error} <button onClick={watch.retry} className="ml-2 underline">Tekrar dene</button></p>}
              </div>
            </section>
            <section aria-label="Zaman damgalı transkript" className="max-h-[30rem] overflow-y-auto border border-hair">
              <h2 className="sticky top-0 border-b border-hair bg-paper p-3 text-sm font-medium">Transkript</h2>
              {!chunks.length && <p className="p-3 text-sm text-ink-3">Bu video için transkript bulunamadı.</p>}
              {stale.length > 0 && <p role="status" className="border-b border-hair p-3 text-xs text-ink-3">{stale.length} düzeltme, video yeniden işlendiği için uygulanmadı.</p>}
              {chunks.some((c) => c.corrected) && <p className="border-b border-hair p-3 text-xs text-ink-3">Düzeltilen satırlar sorulara ve alıştırmalara yeni haliyle girer; eski cevaplardaki alıntılar “kaynak değişmiş” sayılır.</p>}
              {chunks.map((c) => <TranscriptChunk key={c.index} chunk={c} active={time >= c.start_seconds && time < c.end_seconds}
                onSeek={() => seek(c.start_seconds)}
                onSave={async (index, text) => { const next = await api.correctTranscript(courseId, selected, index, text); setChunks((list) => list.map((x) => (x.index === index ? { ...x, ...next } : x))) }}
                onRevert={async (index) => { const next = await api.revertTranscript(courseId, selected, index); setChunks((list) => list.map((x) => { if (x.index !== index) return x; const { original_text, ...rest } = x; return { ...rest, ...next } })) }} />)}
            </section>
          </div>
          <section aria-label="Videoya soru sor" className="border border-hair p-5">
            <h2 className="text-lg font-medium tracking-[-0.03em]">Bu videoya sor</h2>
            <p className="mt-2 text-xs text-ink-3">Deneysel yanıtlar hata içerebilir. Özellikle formülleri kaynak videodan kontrol et.</p>
            <form onSubmit={ask} className="mt-4 flex flex-wrap gap-3">
              <input aria-label="Video hakkında soru" value={question} maxLength={2000} onChange={e => setQuestion(e.target.value)}
                placeholder="Bu bölümde ne anlatılıyor?" className="min-w-0 flex-1 border border-hair bg-paper px-3 py-2 text-sm" />
              <Btn type="submit" disabled={asking || !question.trim()}>{asking ? 'Kaynaklar inceleniyor…' : 'Sor'}</Btn>
            </form>
            {asking && <p role="status" className="mt-3 text-sm">Kaynak bölümü ve kayıtlı izleme aralıkları kontrol ediliyor.</p>}
            {answer && <div aria-label="Video yanıtı" className="mt-5 space-y-3">
              {answer.learning_state && <p className="font-mono text-xs text-accent" aria-label="İlgili bölümün izlenme durumu">
                {{ WATCHED: 'İlgili bölüm izlendi', PARTIALLY_WATCHED: 'İlgili bölüm kısmen izlendi', UNWATCHED: 'İlgili bölüm henüz izlenmedi', UNKNOWN: 'İzlenme durumu belirsiz' }[answer.learning_state]}
              </p>}
              {answer.question && <p className="text-sm text-ink-2">Soru: {answer.question}</p>}
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{answer.answer}</p>
              {hasSteps(answer) && <section aria-label="Tahtada anlatım" className="pt-2">
                <Suspense fallback={<p role="status" className="text-sm text-ink-2">Tahta yükleniyor…</p>}><StepBoard steps={answer.steps} evidence={answer.citations || []}
                  onSource={item => { if (Number.isFinite(item.ms)) seek(item.ms / 1000) }} /></Suspense>
              </section>}
              <p className="text-xs text-ink-3" aria-label="Açıklamanın üretim durumu">
                {answer.status === 'GUIDANCE' ? 'Kaynak bulundu; açıklama henüz üretilmedi.'
                  : answer.generation_status === 'SOURCE_CONFLICT' ? 'Kaynak tutarsızlığı nedeniyle model çağrılmadı.'
                  : answer.generation_status === 'REJECTED_CONCEPT_CONFLICT' ? 'Tutarlılık kontrolünü geçemeyen model açıklaması gösterilmedi.'
                  : answer.llm_used ? 'Yerel model kullanıldı; anlamsal doğruluk henüz onaylanmış değildir.'
                  : 'Bu sonuç model açıklaması değildir.'}
              </p>
              {answer.relevant_segment && <div className="flex flex-wrap items-center gap-3 border border-hair p-3 text-sm">
                <span className="min-w-0 break-words">{answer.relevant_segment.title} · {videoTime(answer.relevant_segment.start_ms / 1000)}–{videoTime(answer.relevant_segment.end_ms / 1000)}</span>
                <button type="button" onClick={() => seek(answer.relevant_segment.start_ms / 1000)} className="border border-hair px-3 py-2 text-accent">İlgili bölüme git</button>
                {answer.status === 'GUIDANCE' && <Btn type="button" disabled={asking} onClick={() => ask(null, true)}>Şimdi açıkla</Btn>}
              </div>}
              {answer.source_warnings?.map((warning, i) => <p key={i} role="alert" className="border border-hair p-3 text-sm text-kopuk">{warning.message}</p>)}
              {answer.background_references?.length > 0 && <section aria-label="Videodan ayrı doğrulanmış başvuru bilgisi" className="border border-hair p-3">
                <h3 className="text-sm font-medium">Doğrulanmış başvuru bilgisi · video alıntısı değildir</h3>
                {answer.background_references.map(reference => <div key={reference.url} className="mt-2 text-sm">
                  <p>{reference.statement}</p>
                  <a href={reference.url} target="_blank" rel="noreferrer noopener" className="mt-1 inline-block text-xs text-accent underline">{reference.source} — {reference.concept}</a>
                </div>)}
              </section>}
              <p className="text-xs text-ink-3">{answer.note}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {answer.citations.map(c => <button key={c.n} onClick={() => seek(c.timestamp_ms / 1000)} className="border border-hair p-3 text-left hover:border-accent">
                  <span className="font-mono text-xs text-accent">[{c.n}] {videoTime(c.timestamp_ms / 1000)}</span>
                  <span className="mt-1 line-clamp-3 block text-sm">{c.transcript || 'İlgili video karesi'}</span>
                </button>)}
              </div>
            </div>}
          </section>
          <section aria-label="Video kareleri">
            <h2 className="mb-3 text-lg font-medium">Kareler <span className="font-mono text-sm text-ink-3">{frames.length}</span></h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {(showAll ? frames : frames.slice(0, 12)).map(f => <button key={f.index} className="overflow-hidden border border-hair text-left hover:border-accent" onClick={() => seek(f.timestamp_ms / 1000)}>
                <FrameImage courseId={courseId} videoId={selected} index={f.index} />
                <span className="block p-2 font-mono text-xs">{videoTime(f.timestamp_ms / 1000)}</span>
              </button>)}
            </div>
            {frames.length > 12 && <button className="mt-3 text-sm text-accent" onClick={() => setShowAll(!showAll)}>{showAll ? 'Daha az göster' : 'Tüm kareleri göster'}</button>}
          </section>
        </>}
      </main>
    </div>
  </PageFrame>
}
