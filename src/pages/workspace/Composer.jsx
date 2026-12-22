import { isSubmitKey } from "../../lib/composer-keys";
import { videoTime } from "../../lib/video";

// Soru kutusu: yazı alanı, gönder, yeniden dene, bağlam satırı.
export default function Composer({
  ask, retryRequest, busy, question, setQuestion, canSend, selected, viewport, videoId, currentMs, onPick, clip, onClipClear,
}) {
  return (
            <form onSubmit={ask} className="chat-composer">
              {retryRequest && (
                <button
                  type="button"
                  disabled={busy}
                  className="product-link"
                  onClick={() => ask(null, null, "default", retryRequest)}
                >
                  Son soruyu yeniden dene
                </button>
              )}
              <label htmlFor="unified-question" className="sr-only">
                Ders kaynaklarına sorun
              </label>
              {clip && (
                <figure className="composer-clip" aria-label="Seçtiğin alan">
                  <img src={clip.image} alt="Seçtiğin alan" />
                  <figcaption role="status">
                    {clip.status === "reading"
                      ? "Alandaki yazı okunuyor…"
                      : clip.text
                        ? `Okunan yazı: ${clip.text}`
                        : "Bu alanda okunabilir yazı bulunamadı; soru o anın kaynağından cevaplanır."}
                    {clip.drawingStatus === "reading" && <span className="composer-clip-drawing">Çizim inceleniyor… (bitmeden gönderirsen yalnızca yazı gider)</span>}
                    {clip.drawing && <span className="composer-clip-drawing">Çizim (modelin yorumu, doğrulanmadı): {clip.drawing}</span>}
                    {clip.drawingStatus === "failed" && <span className="composer-clip-drawing">Çizim incelenemedi.</span>}
                  </figcaption>
                  <button type="button" onClick={onClipClear} aria-label="Seçimi sorudan çıkar">✕</button>
                </figure>
              )}
              <div className="composer-row">
                <div className="composer-field">
              <textarea
                  id="unified-question"
                  value={question}
                  maxLength={2000}
                  rows={2}
                  onChange={(e) => setQuestion(e.target.value)}
                  aria-describedby="composer-hint"
                  onKeyDown={(e) => {
                    if (!isSubmitKey(e)) return;
                    e.preventDefault();
                    if (canSend) void ask(e);
                  }}
                  placeholder={
                    selected
                      ? `${selected.kind === "VIDEO" ? "Bu anda" : "Bu bölümde"} anlamadığın ne var?`
                      : "Dersin hakkında bir soru sor…"
                  }
                />
                  {onPick && selected?.status === "READY" && ["PDF", "PPTX", "VIDEO"].includes(selected.kind) && (
                    <button type="button" className="composer-pick" onClick={onPick} aria-label="Ekrandan seçip sor" title="Ekrandan seçip sor">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                        <path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  )}
                  <button
                  type="submit"
                  className="send-arrow"
                  disabled={!canSend}
                  aria-label={busy ? "İnceleniyor…" : "Gönder"}
                  title={busy ? "İnceleniyor…" : "Gönder (Enter)"}
                >
                  {busy ? (
                    <span aria-hidden>…</span>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                      <path d="M8 13V3M8 3L3.5 7.5M8 3l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
                </div>
              </div>
              <div className="composer-meta">
                <small id="composer-hint" className="composer-hint">
                  Enter gönderir · Shift+Enter yeni satır
                </small>
                <span>
                  {selected?.status === "READY"
                    ? "Bağlam: " +
                      selected.title +
                      (viewport?.page
                        ? " · Sayfa " + viewport.page
                        : viewport?.slide
                          ? " · Slayt " + viewport.slide
                          : videoId
                            ? " · " + videoTime(currentMs / 1000)
                            : "") +
                      (viewport?.region ? " · Bölge seçili" : "")
                    : "Dersin hazır kaynakları"}
                </span>
              </div>
            </form>
  );
}
