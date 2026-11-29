import { useEffect, useState } from 'react'
import { api } from '../api/endpoints'

// İşlenemeyen materyal açıldığında görüntüleyici boş kalmaz: nedeni ve yapılabilecek şey gösterilir.
// PDF'lerde neden sunucunun Türkçe karşılığından (`status.error.message_tr`) okunur.
export default function MaterialProblem({ material, busy, onRetry, onReupload }) {
  const [reason, setReason] = useState(null)
  useEffect(() => {
    setReason(null)
    if (material.kind !== 'PDF') return
    const abort = new AbortController()
    Promise.resolve(api.document(material.source_id, abort.signal))
      .then((d) => {
        if (!abort.signal.aborted) setReason(d?.status?.error?.message_tr || null)
      })
      .catch(() => {})
    return () => abort.abort()
  }, [material.id, material.kind, material.source_id])
  return (
    <section className="material-problem" role="status" aria-label="Materyal işlenemedi">
      <span className="product-eyebrow">İşlenemedi</span>
      <h3>Bu materyal okunamadı</h3>
      <p>{reason || 'Dosya hazırlanırken bir sorun oluştu.'}</p>
      <p className="product-note">Bu materyal soru cevaplarında ve sayımlarda kullanılmıyor.</p>
      <div className="product-actions">
        {material.retryable && (
          <button type="button" className="workspace-toggle" disabled={busy} onClick={onRetry}>
            Yeniden dene
          </button>
        )}
        <button type="button" className="product-link" disabled={busy} onClick={onReupload}>
          Yeniden yükle
        </button>
      </div>
    </section>
  )
}
