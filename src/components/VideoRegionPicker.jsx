import { useEffect, useState } from 'react'
import { cropToJpeg, framePoint, rectangle } from '../lib/region'

// "Ekrandan seçip sor" (video): video duraklar, öğrenci karenin bir bölümünü çizer, soru o ana ve bölgeye bağlanır.
export default function VideoRegionPicker({ player, picking, onPickDone, region, onRegion, onClip, children }) {
  const [selecting, setSelecting] = useState(false)
  const [drag, setDrag] = useState(null)
  useEffect(() => {
    if (!picking) return
    player.current?.pause()
    setSelecting(true)
    onPickDone?.()
  }, [picking, onPickDone, player])
  // Video oynar ya da sarılırsa seçim artık o kareye ait değildir.
  useEffect(() => {
    const video = player.current
    if (!video || !region) return undefined
    const drop = () => onRegion(null)
    video.addEventListener('play', drop)
    video.addEventListener('seeking', drop)
    return () => {
      video.removeEventListener('play', drop)
      video.removeEventListener('seeking', drop)
    }
  }, [region, onRegion, player])
  const point = (e) => {
    const video = player.current
    return framePoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), video?.videoWidth, video?.videoHeight)
  }
  // Kayıtlı oranlar kareye göredir; kutu aynı yere çizilsin diye video öğesine geri çevrilir.
  const style = () => {
    const box = drag ? rectangle(drag.start, drag.end) : region
    const video = player.current
    if (!box) return null
    const w = video?.clientWidth || 1
    const h = video?.clientHeight || 1
    const vw = video?.videoWidth || w
    const vh = video?.videoHeight || h
    const scale = Math.min(w / vw, h / vh)
    const fw = (vw * scale) / w
    const fh = (vh * scale) / h
    return {
      left: `${((1 - fw) / 2 + box.x * fw) * 100}%`,
      top: `${((1 - fh) / 2 + box.y * fh) * 100}%`,
      width: `${box.width * fw * 100}%`,
      height: `${box.height * fh * 100}%`,
    }
  }
  const box = style()
  return (
    <div className="video-region">
      {children}
      {(selecting || box) && (
        <div
          className={`video-region-layer${selecting ? ' selecting' : ''}`}
          data-testid="video-region-layer"
          onPointerDown={(e) => {
            if (!selecting) return
            e.currentTarget.setPointerCapture?.(e.pointerId)
            const p = point(e)
            setDrag({ start: p, end: p })
          }}
          onPointerMove={(e) => {
            if (!drag) return
            const p = point(e)
            setDrag((d) => d && { ...d, end: p })
          }}
          onPointerUp={(e) => {
            if (!drag) return
            const b = rectangle(drag.start, point(e))
            setDrag(null)
            setSelecting(false)
            const picked = b.width >= 0.01 && b.height >= 0.01 ? b : null
            onRegion(picked)
            if (picked) onClip?.(cropToJpeg(player.current, picked))
          }}
        >
          {box && <span className="image-region-box" style={box} />}
        </div>
      )}
      {selecting && <p role="status" className="product-note">Videonun üzerinde sormak istediğin yeri sürükleyerek çiz.</p>}
      {region && !selecting && (
        <p className="product-note">
          Bölge seçili. Sorunu sohbete yaz.{' '}
          <button type="button" className="product-link" onClick={() => onRegion(null)}>Seçimi temizle</button>
        </p>
      )}
    </div>
  )
}
