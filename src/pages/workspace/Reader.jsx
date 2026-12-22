import { useCallback } from "react";
import DocumentCanvas from "../../components/DocumentCanvas";
import VideoRegionPicker from "../../components/VideoRegionPicker";
import VideoProgressPanel from "../../components/VideoProgressPanel";
import MaterialSummary from "../../components/MaterialSummary";
import MaterialFind from "../../components/MaterialFind";
import MaterialLinks from "../../components/MaterialLinks";
import WorkspaceStart from "../../components/WorkspaceStart";
import MaterialProblem from "../../components/MaterialProblem";
import { OCR_NOTE, fromImage, locationLabel } from "../../lib/source-label";
import { lastMaterial } from "../../lib/last-material";
import { isFailed } from "../../lib/upload-check";
import ViewerActions from "./ViewerActions";

// Orta sütun: materyal okuyucu (sayfa/video, metin, bölümler, özet).
export default function Reader({
  courseId, selected, videoId, tab, setTab, segments, source, materials, viewerTop, linkNotice, setLinkNotice,
  uploading, retrySelected, setUploadMode, input, select, openLink, openEvidence, chooseSegment, viewportChanged,
  shownPage, hasReadyVideo, hasReadyDocument, openChapterPage, turns, url, player, watch, readTime,
  currentMs, setCurrentMs, initialSeek, pending, viewport, setViewport, picking, onPickDone, onClip, onClipClear, setRenaming, setError,
  confirmDelete, setConfirmDelete, remove,
}) {
  const setRegion = useCallback(
    (region) => {
      if (!region) onClipClear?.();
      setViewport((v) => {
        if (region)
          return { ...(v?.kind === "video" ? v : {}), kind: "video", timestamp_ms: Math.round((player.current?.currentTime || 0) * 1000), region };
        if (!v?.region) return v;
        const { region: _old, ...rest } = v;
        return rest;
      });
    },
    [setViewport, player, onClipClear],
  );
  return (
        <section
          className="material-viewer"
          data-kind={selected?.kind}
          aria-label="Ortak materyal görüntüleyici"
        >
          <div id="center-panel-slot" className="center-panel-slot" />
          <div className="viewer-top">
          <header>
            <span className="product-eyebrow">
              {selected?.kind || "Çalışma alanı"}
            </span>
            <h2 title={selected?.title || undefined}>{selected?.title || "Materyalin burada açılacak"}</h2>
          </header>
          {selected && selected.status === "READY" && (
            <div className="viewer-tabs" role="tablist" aria-label="Materyal görünümü">
              {[
                ["sayfa", videoId ? "Video" : "Sayfa"],
                ["metin", "Metin"],
                ["bolumler", `Bölümler${segments.length > 1 ? " " + segments.length : ""}`],
                ["ozet", "Özet"],
              ].map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} data-on={tab === id} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {selected && (
            <ViewerActions
              selected={selected} courseId={courseId} setRenaming={setRenaming} uploading={uploading}
              retrySelected={retrySelected} setError={setError} confirmDelete={confirmDelete}
              setConfirmDelete={setConfirmDelete} remove={remove}
            />
          )}
          </div>
          <div className="viewer-body">
          <div ref={viewerTop} />
          {linkNotice && (
            <p role="status" className="material-links-notice">
              <span>{linkNotice.text}</span>
              {linkNotice.back && (
                <>
                  {" · "}
                  <button
                    type="button"
                    className="product-link"
                    onClick={() => {
                      const back = linkNotice.back;
                      setLinkNotice(null);
                      void back.go();
                    }}
                  >
                    {linkNotice.back.label}
                  </button>
                </>
              )}
              <button type="button" className="product-link" aria-label="Bildirimi kapat" onClick={() => setLinkNotice(null)}>
                ×
              </button>
            </p>
          )}
          {selected && isFailed(selected) && (
            <MaterialProblem
              material={selected}
              busy={uploading}
              onRetry={retrySelected}
              onReupload={() => {
                setUploadMode(selected.kind === "VIDEO" ? "video" : "document");
                // Bağlantı sekmesi açıksa dosya alanı bir sonraki çizimde oluşur.
                setTimeout(() => input.current?.click());
              }}
            />
          )}
          {!selected && (
            <WorkspaceStart
              materials={materials}
              lastId={lastMaterial(courseId)}
              onOpen={(m) => select(m)}
            />
          )}
          {tab === "sayfa" &&
            selected?.status === "READY" &&
            ["PDF", "PPTX"].includes(selected.kind) && (
              <DocumentCanvas
                onShowText={() => setTab("metin")}
                key={selected.id}
                courseId={courseId}
                material={selected}
                source={source}
                segments={segments}
                onSource={chooseSegment}
                onViewportChange={viewportChanged}
                picking={picking}
                onPickDone={onPickDone}
                onClip={onClip}
                tools={
                  <>
                    {hasReadyVideo && shownPage ? (
                      <MaterialLinks
                        mode="video"
                        courseId={courseId}
                        materialId={selected.id}
                        page={shownPage}
                        onOpen={openLink}
                      />
                    ) : null}
                  </>
                }
                marks={tab === "sayfa" && selected && (() => {
                            const seen = new Set();
                            const marks = turns
                              .flatMap((t) => t.evidence || [])
                              .filter((e) => e.material_id === selected.id && (e.location?.kind === "page" || e.location?.kind === "slide"))
                              .filter((e) => { const k = locationLabel(e.location); if (seen.has(k)) return false; seen.add(k); return true; });
                            if (!marks.length) return null;
                            return (
                              <nav className="bookmark-rail" aria-label="Cevaplarda kullanılan sayfalar">
                                <span className="bookmark-label">ŞERİTLER</span>
                                {marks.map((e, i) => (
                                  <button key={e.id} type="button" className="bookmark" data-i={i % 4} onClick={() => openEvidence(e)}>
                                    {locationLabel(e.location)}
                                  </button>
                                ))}
                              </nav>
                            );
                          })()}
              />
            )}
          {tab === "sayfa" && videoId && !isFailed(selected) && (
            <div className="video-view">
              {selected.status !== "READY" && (
                <p role="status" className="product-note">Videoyu şimdi izleyebilirsin. Soru sormak için işlenmesi sürüyor.</p>
              )}
              {url?.id === videoId ? (
                <VideoRegionPicker
                  player={player}
                  picking={picking}
                  onPickDone={onPickDone}
                  region={viewport?.region}
                  onRegion={setRegion}
                  onClip={onClip}
                >
                <video
                  key={videoId}
                  ref={player}
                  src={url.value}
                  controls
                  aria-label="Ortak ders videosu"
                  onLoadedMetadata={(e) => {
                    if (pending.current !== null || watch.progress) {
                      e.currentTarget.currentTime =
                        (pending.current ?? watch.progress?.position_ms ?? 0) /
                        1000;
                      initialSeek.current = true;
                    }
                  }}
                  onTimeUpdate={(e) => {
                    watch.observe();
                    setCurrentMs(
                      Math.round(e.currentTarget.currentTime * 1000),
                    );
                  }}
                  onPlay={watch.observe}
                  onPlaying={watch.observe}
                  onPause={watch.flush}
                  onEnded={watch.flush}
                  onSeeking={watch.reset}
                  onSeeked={watch.seeked}
                  onRateChange={watch.reset}
                  onWaiting={watch.reset}
                />
                </VideoRegionPicker>
              ) : (
                <p role="status">Video açılıyor…</p>
              )}
              {selected.status === "READY" && hasReadyDocument && url?.id === videoId && (
                <MaterialLinks
                  mode="page"
                  courseId={courseId}
                  materialId={selected.id}
                  getTimeMs={readTime}
                  onOpen={openLink}
                />
              )}
              {selected.status === "READY" && <VideoProgressPanel
                progress={
                  watch.progress?.video_id === videoId ? watch.progress : null
                }
                currentMs={currentMs}
                resumeMs={watch.resumeMs}
                saving={watch.saving || watch.pending}
                error={watch.error}
                onRetry={watch.retry}
                onResume={(ms) => {
                  if (player.current) {
                    player.current.currentTime = ms / 1000;
                    setCurrentMs(ms);
                  }
                }}
              />}
            </div>
          )}
          {tab === "metin" && source && (
            <details
              className="source-transcript"
              open
            >
              <summary title={fromImage(source.location) ? OCR_NOTE : undefined}>
                {videoId ? "Transkript" : "Çıkarılan kaynak metni"} ·{" "}
                {locationLabel(source.location)}
              </summary>
              <p
                onMouseUp={() => {
                  if (selected?.kind === "TXT") return;
                  const text = window.getSelection()?.toString().trim();
                  if (
                    !text ||
                    text.length > 1500 ||
                    !source.text.includes(text)
                  )
                    return;
                  const location = source.location;
                  setViewport((v) => ({
                    ...v,
                    ...(videoId
                      ? {
                          kind: "video",
                          timestamp_ms: Math.round(
                            (player.current?.currentTime || 0) * 1000,
                          ),
                        }
                      : location.kind === "page"
                        ? { kind: "page", page: location.page }
                        : { kind: "slide", slide: location.slide }),
                    selected_text: text,
                  }));
                }}
              >
                {source.text}
              </p>
              {selected?.kind !== "TXT" && (
                <p className="viewer-note">
                  Bu metinden bir ifade seçerek soruna bağlayabilirsin.
                  {viewport?.selected_text && (
                    <>
                      {" "}
                      Seçili: “{viewport.selected_text.slice(0, 90)}”{" "}
                      <button
                        className="product-link"
                        onClick={() =>
                          setViewport((v) => ({
                            ...v,
                            selected_text: undefined,
                          }))
                        }
                      >
                        Metin seçimini temizle
                      </button>
                    </>
                  )}
                </p>
              )}
            </details>
          )}
          {tab === "bolumler" && selected && selected.status === "READY" && (
            <MaterialFind
              courseId={courseId}
              material={selected}
              labelOf={locationLabel}
              onOpenSource={(src) =>
                openEvidence({ material_id: selected.id, id: src.id })
              }
            />
          )}
          {tab === "ozet" && selected && selected.status === "READY" && (
            <MaterialSummary
              courseId={courseId}
              material={selected}
              labelOf={locationLabel}
              onOpenSource={(src) =>
                openEvidence({ material_id: selected.id, id: src.id })
              }
            />
          )}
          {tab === "bolumler" && segments.length > 1 && (
            <details className="source-sections" open>
              <summary>
                Kaynak bölümleri <span>{segments.length}</span>
              </summary>
              <div>
                {segments.map((s) => (
                  <button
                    key={s.id}
                    className={s.id === source?.id ? "active" : ""}
                    onClick={() => chooseSegment(s)}
                  >
                    <span className="source-badge">
                      {locationLabel(s.location)}
                    </span>
                    <span>{s.text}</span>
                  </button>
                ))}
              </div>
            </details>
          )}
          </div>
        </section>
  );
}
