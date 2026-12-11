import { api } from "../../api/endpoints";
import { videoErrorText } from "../../lib/video";

// Okuyucunun ⋮ menüsü: yeniden adlandır, yeniden dene, indir, kaldır.
export default function ViewerActions({
  selected, courseId, setRenaming, uploading, retrySelected, setError, confirmDelete, setConfirmDelete, remove,
}) {
  return (
            <details className="viewer-more">
            <summary aria-label="Diğer işlemler" title="Diğer işlemler">⋮</summary>
            <footer className="viewer-actions">
              {selected.can_manage && (
                <button
                  className="product-link"
                  onClick={() => setRenaming(selected)}
                >
                  Yeniden adlandır
                </button>
              )}
              {selected.retryable && (
                <button
                  className="product-link"
                  disabled={uploading}
                  onClick={retrySelected}
                >
                  İşlemeyi yeniden dene
                </button>
              )}
              {["PPTX", "TXT", "PDF"].includes(selected.kind) && (
                <button
                  className="product-link"
                  onClick={async () => {
                    try {
                      const blob =
                        selected.kind === "PDF"
                          ? await api.file(selected.source_id)
                          : await api.knowledgeFile(courseId, selected.id);
                      const u = URL.createObjectURL(blob),
                        a = document.createElement("a");
                      a.href = u;
                      a.download = selected.filename || selected.title;
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(u), 60000);
                    } catch (e) {
                      setError(videoErrorText(e));
                    }
                  }}
                >
                  Özgün dosyayı indir
                </button>
              )}
              {selected.can_manage !== false &&
                (confirmDelete ? (
                  <>
                    <p>
                      Materyal, kaynakları ve bunlara bağlı yanıt içerikleri
                      kalıcı olarak kaldırılsın mı?
                    </p>
                    <button
                      disabled={uploading}
                      className="product-link"
                      onClick={remove}
                    >
                      Kalıcı olarak kaldır
                    </button>
                    <button onClick={() => setConfirmDelete(false)}>
                      Vazgeç
                    </button>
                  </>
                ) : (
                  <button
                    className="product-link"
                    onClick={() => setConfirmDelete(true)}
                  >
                    Materyali kaldır
                  </button>
                ))}
            </footer>
            </details>
  );
}
