import { mb } from "../../lib/limits";
import { sizeHint } from "../../lib/upload-check";
import { videoErrorText } from "../../lib/video";

// Sol sütun: ders materyalleri, ekleme, arama ve kapsam.
export default function SourcesPanel({
  railOpen, toggleRail, materials, uploadMode, setUploadMode, link, setLink, linkBusy, importLink,
  limits, uploading, input, uploadMany, materialFilter, setMaterialFilter, refresh, setError,
  scopeMode, setScopeMode, references, setReferences, selected, selectedMaterials, setSelectedMaterials,
  loading, select,
}) {
  return (
        <aside className="material-rail" aria-label="Ortak ders materyalleri" data-collapsed={railOpen ? undefined : "true"}>
          {!railOpen ? (
            <button type="button" className="rail-expand" onClick={toggleRail} aria-expanded="false" title="Kaynakları aç">
              <span aria-hidden>›</span>
              <span className="rail-expand-label">Kaynaklar · {materials.length}</span>
            </button>
          ) : (
          <>
          <div className="section-heading">
            <h2>Kaynaklar</h2>
            <span>{materials.length}</span>
            <button type="button" className="rail-collapse" onClick={toggleRail} aria-expanded="true" title="Kaynakları kapat" aria-label="Kaynakları kapat">
              ‹
            </button>
          </div>
          <details className="rail-add" open={materials.length === 0 || undefined}>
          <summary>+ Ekle</summary>
          <div className="upload-tabs" aria-label="Materyal ekleme yöntemi">
            {[
              ["document", "Belge"],
              ["video", "Video"],
              ["link", "Bağlantı"],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-pressed={uploadMode === id}
                onClick={() => setUploadMode(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {uploadMode === "link" ? (
            <form className="product-form link-import" onSubmit={importLink}>
              <label>
                YouTube veya Drive bağlantısı
                <input
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://…"
                  maxLength={2048}
                />
              </label>
              <button
                className="workspace-toggle"
                disabled={linkBusy || !link.trim()}
              >
                {linkBusy ? "Video alınıyor…" : "Bağlantıdan ekle"}
              </button>
              <p>
                Drive: bağlantıya sahip herkes erişebilmeli. En fazla {mb(limits.video_bytes)} / 2
                saat.
              </p>
            </form>
          ) : (
            <>
              <button
                className="upload-drop"
                disabled={uploading}
                onClick={() => input.current?.click()}
              >
                <span aria-hidden>＋</span>
                {uploading
                  ? "Materyal ekleniyor…"
                  : uploadMode === "video"
                    ? "Video yükle"
                    : "Belge yükle"}
                <small>
                  {uploadMode === "video"
                    ? sizeHint("video", limits)
                    : sizeHint("document", limits)}
                </small>
              </button>
              <input
                ref={input}
                type="file"
                className="sr-only"
                multiple={uploadMode !== "video"}
                aria-label="Ortak ders materyali seç"
                accept={
                  uploadMode === "video" ? ".mp4,.webm" : ".pdf,.pptx,.docx,.txt"
                }
                onChange={(e) => {
                  void uploadMany(Array.from(e.target.files || []));
                  e.target.value = "";
                }}
              />
            </>
          )}
          </details>
          <details className="rail-tools">
          <summary>Ara ve kapsam</summary>
          <label className="sr-only" htmlFor="material-filter">
            Materyallerde ara
          </label>
          <input
            id="material-filter"
            className="material-filter"
            value={materialFilter}
            onChange={(e) => setMaterialFilter(e.target.value)}
            placeholder="Kaynak ara…"
          />
          <button
            className="product-link text-xs"
            onClick={() => refresh().catch((e) => setError(videoErrorText(e)))}
          >
            İşleme durumunu yenile
          </button>
          <label className="scope-control">
            Arama kapsamı
            <select
              aria-label="Arama kapsamı"
              value={scopeMode}
              onChange={(e) => {
                const mode = e.target.value;
                setScopeMode(mode);
                setReferences((rs) =>
                  rs.filter(
                    (r) =>
                      mode === "course" ||
                      (mode === "active"
                        ? r.material_id === selected?.id
                        : selectedMaterials.includes(r.material_id)),
                  ),
                );
              }}
            >
              <option value="course">Tüm ders kaynakları</option>
              <option value="active">Yalnız açık materyal</option>
              <option value="selected">Seçtiğim kaynaklar</option>
            </select>
          </label>
          </details>
          {selectedMaterials.length > 0 && (
            <p className="product-note">
              {selectedMaterials.length} kaynak seçili{" "}
              <button
                className="product-link"
                onClick={() => {
                  setSelectedMaterials([]);
                  setReferences([]);
                  setScopeMode("course");
                }}
              >
                Seçimi temizle
              </button>
            </p>
          )}
          {references.length > 0 && (
            <p className="product-note">
              {references.length} açık kaynak referansı{" "}
              <button
                className="product-link"
                onClick={() => setReferences([])}
              >
                Referansları temizle
              </button>
            </p>
          )}
          <div className="material-list">
            {loading && <p role="status">Kaynaklar yükleniyor…</p>}
            {!loading && !materials.length && (
              <p className="product-note">
                İlk kaynağını ekle. Her materyal bu derse bağlı kalır.
              </p>
            )}
            {materials
              .filter((m) =>
                m.title
                  .toLocaleLowerCase("tr")
                  .includes(materialFilter.toLocaleLowerCase("tr")),
              )
              .map((m) => (
                <div key={m.id} className="material-choice">
                  <input
                    type="checkbox"
                    aria-label={`${m.title} kaynağını seç`}
                    disabled={m.status !== "READY"}
                    checked={selectedMaterials.includes(m.id)}
                    onChange={(e) => {
                      setScopeMode("selected");
                      setSelectedMaterials((ids) =>
                        e.target.checked
                          ? [...ids, m.id]
                          : ids.filter((id) => id !== m.id),
                      );
                      setReferences((refs) =>
                        refs.filter((r) => r.material_id !== m.id),
                      );
                    }}
                  />
                  <button
                    key={m.id}
                    onClick={() => select(m)}
                    className={`material-item ${m.id === selected?.id ? "active" : ""}`}
                    data-kind={m.kind}
                    data-type={m.type || m.documentType || ""}
                  >
                    <span className="source-badge">{m.kind}</span>
                    <strong title={m.title}>{m.title}</strong>
                    <small>
                      {m.status === "READY"
                        ? "Hazır"
                        : ["FAILED", "failed"].includes(m.status)
                          ? "İşlenemedi"
                          : m.status === "UNAVAILABLE"
                            ? "Servise ulaşılamıyor"
                            : "İşleniyor"}
                      {m.page_count
                        ? ` · ${m.page_count} ${m.kind === "PPTX" ? "slayt" : "sayfa"}`
                        : ""}
                    </small>
                  </button>
                </div>
              ))}
          </div>
          </>
          )}
        </aside>
  );
}
