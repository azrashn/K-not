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
