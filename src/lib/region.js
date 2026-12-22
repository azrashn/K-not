// Ekrandan seçilen dikdörtgen: görüntünün içinde 0–1 arası oranlar.
const clamp = (v) => Math.min(1, Math.max(0, v))

/** Video öğesindeki noktayı, siyah kenarlar hariç kare oranına çevirir. */
export function framePoint(clientX, clientY, box, videoWidth, videoHeight) {
  let { left, top, width, height } = box
  if (videoWidth && videoHeight && width && height) {
    const scale = Math.min(width / videoWidth, height / videoHeight)
    left += (width - videoWidth * scale) / 2
    top += (height - videoHeight * scale) / 2
    width = videoWidth * scale
    height = videoHeight * scale
  }
  return { x: clamp((clientX - left) / (width || 1)), y: clamp((clientY - top) / (height || 1)) }
}

export function rectangle(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

/** Seçilen parçayı küçük bir JPEG'e çevirir (data URL); tarayıcı çizemiyorsa null. */
export function cropToJpeg(source, region, maxWidth = 900) {
  const w = source?.videoWidth || source?.naturalWidth
  const h = source?.videoHeight || source?.naturalHeight
  if (!w || !h || !region) return null
  try {
    const sw = Math.max(1, Math.round(region.width * w))
    const sh = Math.max(1, Math.round(region.height * h))
    const scale = Math.min(1, maxWidth / sw)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(sw * scale))
    canvas.height = Math.max(1, Math.round(sh * scale))
    canvas.getContext('2d').drawImage(source, Math.round(region.x * w), Math.round(region.y * h), sw, sh, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.85, 0.6, 0.4]) {
      const url = canvas.toDataURL('image/jpeg', quality)
      if (url.length < 230000) return url
    }
    return null
  } catch {
    return null
  }
}

const ATTACHED = '\n\nSeçtiğim alandaki '

/** Soruyu öğrencinin yazdığı kısım ve ekrandan eklenen kısım olarak ayırır. */
export function splitAttached(question = '') {
  const at = question.indexOf(ATTACHED)
  return at < 0 ? { typed: question, attached: '' } : { typed: question.slice(0, at), attached: question.slice(at + 2) }
}

// Seçilen grafiğin resmi, "video olarak anlat" denince kullanılmak üzere bu oturumda tutulur.
const FIGURES = 'knot.figures'
const readFigures = () => { try { return JSON.parse(sessionStorage.getItem(FIGURES)) || [] } catch { return [] } }

export function rememberFigure(drawing, image) {
  try { sessionStorage.setItem(FIGURES, JSON.stringify([{ drawing, image }, ...readFigures()].slice(0, 6))) } catch { /* depolama dolu ya da kapalı */ }
}

/** Sorunun eklediği çizim tarifinden seçilen resmi bulur (base64); yoksa null. */
export function recallFigure(question = '') {
  const found = readFigures().find((f) => f.drawing && question.includes(f.drawing))
  return found ? found.image.slice(found.image.indexOf(',') + 1) : null
}
