import { useState } from "react";
import { Btn } from "../../components/ui";
import AnswerText from "../../components/AnswerText";
import WhyFound from "../../components/WhyFound";
import ClaimSupport from "../../components/ClaimSupport";
import { modeLabel, statusLabel, stampFor, isExcerpt } from "../../lib/answer-labels";
import { OCR_NOTE, fromImage, locationLabel } from "../../lib/source-label";
import LessonVideoControls from "../../components/LessonVideo";
import { pagesFromEvidence } from "../../lib/lesson-video";
import { hasSteps } from "../../lib/board/content";
import AnswerMoreMenu from "./AnswerMoreMenu";
import { QuoteBlock, suggestionQuestions, watchLabel } from "./helpers";

// Konuşma: öneriler ve cevap kartları (damga, atıflar, kaynaklar, devam düğmeleri).
export default function Thread({
  boardVisible, onChatScroll, chatScroll, chatLoading, turns, hasReadyMaterial, selected, viewport,
  setQuestion, openEvidence, references, setReferences, scopeMode, setScopeMode, setSelectedMaterials,
  busy, ask, navigate, courseId, materials, openChapterPage, showTurnOnBoard, draft,
}) {
  // Kaynaklar varsayılan olarak kapalı; kişi isterse "Kaynaklar" düğmesiyle açar.
  const [openSources, setOpenSources] = useState({});
  function sourceButton(e) {
    return (
      <button key={e.id} onClick={() => openEvidence(e)} className="answer-source" data-kind={e.kind} title={e.title}>
        <span className="source-badge" title={fromImage(e.location) ? OCR_NOTE : undefined}>
          [{e.n}] {e.kind} · {locationLabel(e.location)}
        </span>
        <strong>{e.title}</strong>
        <span aria-hidden>↗</span>
      </button>
    );
  }
  function compareCheck(e) {
    const checked = references.some((r) => r.id === e.id);
    return (
      <label key={e.id} className="reference-check">
          <input
            type="checkbox"
            checked={checked}
            aria-label={`${e.title} ${locationLabel(e.location)} referansını karşılaştır`}
            onChange={(event) => {
              setReferences((rs) =>
                event.target.checked
                  ? [...rs, e].slice(-8)
                  : rs.filter((r) => r.id !== e.id),
              );
              if (event.target.checked && scopeMode === "selected")
                setSelectedMaterials((ids) =>
                  ids.includes(e.material_id) ? ids : [...ids, e.material_id],
                );
              if (
                event.target.checked &&
                scopeMode === "active" &&
                e.material_id !== selected?.id
              ) {
                setScopeMode("selected");
                setSelectedMaterials([
                  ...new Set(
                    [
                      selected?.id,
                      e.material_id,
                      ...references.map((r) => r.material_id),
                    ].filter(Boolean),
                  ),
                ]);
              }
            }}
          />
          [{e.n}] {e.title} · {locationLabel(e.location)}
        </label>
    );
  }
  return (
            <div
              className="chat-messages scroll-quiet"
              hidden={boardVisible}
              onScroll={onChatScroll}
              ref={chatScroll}
              aria-live="polite"
            >
              {chatLoading && <p role="status">Konuşma açılıyor…</p>}
              {!turns.length && !chatLoading && (
                <div className="assistant-welcome">
                  <span className="assistant-symbol" aria-hidden>
                    ✳
                  </span>
                  <h3>Okurken aklına takılanı sor.</h3>
                  <p>
                    Seçili materyali, sayfayı veya video anını soruna
                    bağlayabilirim. Yanıtın kaynağına tek tıkla dönebilirsin.
                  </p>
                  <div>
                    {suggestionQuestions(selected, viewport).map(({ label, text }) => (
                      <button
                        key={label}
                        disabled={!hasReadyMaterial}
                        title={hasReadyMaterial ? undefined : "Önce bir materyal ekle"}
                        onClick={() => setQuestion(text)}
                      >
                        {label} ↗
                      </button>
                    ))}
                    {!hasReadyMaterial && <small>Önce bir materyal ekle.</small>}
                  </div>
                </div>
              )}
              {turns.map((t, i) => {
                const evidence = t.evidence || [],
                  used = t.retrieval?.used_source_ids || [],
                  // Metinde [n] ile anılan kaynaklar da "kullanılan" sayılır (model atıfı doğrulanamasa bile).
                  citedNumbers = new Set(
                    [...String(t.answer || "").matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])),
                  ),
                  primary = evidence.filter(
                    (e) => used.includes(e.id) || citedNumbers.has(Number(e.n)),
                  ),
                  shown = primary.length ? primary : evidence,
                  rest = evidence.filter(
                    (e) => !shown.some((s) => s.id === e.id),
                  );
                return (
                  <article
                    key={i}
                    className="chat-turn"
                    data-last={i === turns.length - 1 ? "true" : undefined}
                    aria-label={`Ders yanıtı ${i + 1}`}
                  >
                    <div className="user-message">
                      <span>Sorun</span>
                      <p>{t.question || "Önceki soru"}</p>
                    </div>
                    <div className="assistant-message" data-tone={stampFor(t)?.tone || "none"}>
                      <div className="message-head">
                      <span className="message-author">✳ K-NOT</span>
                      {stampFor(t) && (
                        <span className="catalog-stamp" data-tone={stampFor(t).tone}>{stampFor(t).text}</span>
                      )}
                      </div>
                      {modeLabel(t.response_mode) && (
                        <span className="answer-mode" data-mode={t.response_mode}>
                          {modeLabel(t.response_mode)}
                        </span>
                      )}
                      {isExcerpt(t) ? (
                        <QuoteBlock
                          text={t.answer}
                          label={"KAYNAKTAN ALINTI" + ((primary[0] || evidence[0]) ? " · " + locationLabel((primary[0] || evidence[0]).location) : "")}
                          note={fromImage((primary[0] || evidence[0])?.location) ? OCR_NOTE : undefined}
                        />
                      ) : (
                        <AnswerText
                          className="answer-text"
                          sentences={t.sentence_support}
                          summary={t.sentence_support_summary}
                          text={t.answer}
                          onCite={(n) => {
                            const e = evidence.find((x) => Number(x.n) === n);
                            if (e) void openEvidence(e);
                          }}
                        />
                      )}
                      <ClaimSupport claims={t.claims} calm />
                      {t.visual_analysis?.status === "IMAGE_PROVIDED" && (
                        <p className="product-note">
                          Özgün kaynak görüntüsü yerel modele gönderildi ·
                          Görsel yorum doğrulanmadı
                          {t.visual_analysis.region ? " · Seçili bölge" : ""}
                        </p>
                      )}
                      {(isExcerpt(t) || !stampFor(t) || openSources[i]) && <p className={stampFor(t) && !isExcerpt(t) ? "answer-status answer-status-quiet" : "answer-status"}>{statusLabel(t)}</p>}
                      {t.generation_detail && (
                        <p className="answer-status-detail">
                          Ayrıntı: <code>{t.generation_detail}</code>
                        </p>
                      )}
                      {(t.video_learning || []).map((l) => {
                        // Withheld (unwatched) spans are not in the answer's
                        // evidence; their location comes with the watch state.
                        const loc =
                          evidence.find((e) => e.id === l.source_id)
                            ?.location || l.location;
                        return (
                          <p key={l.source_id} className="viewer-note">
                            {loc ? locationLabel(loc) + " · " : ""}
                            {watchLabel[l.state]}
                          </p>
                        );
                      })}
                      {t.status === "GUIDANCE" && (
                        <Btn disabled={busy} onClick={() => ask(null, t)}>
                          Şimdi açıkla
                        </Btn>
                      )}
                      {(t.conflicts || []).map((c, n) => (
                        <p key={n} className="product-note">
                          Olası kaynak uyuşmazlığı · kesinleştirilmedi.{" "}
                          {c.message}
                        </p>
                      ))}
                      {evidence.length > 0 && openSources[i] && (
                        <div className="answer-sources-panel">
                        <div
                          className="answer-sources"
                          aria-label="Ortak yanıt kaynakları"
                        >
                          <p className="product-eyebrow">
                            {primary.length
                              ? "Yanıtta kullanılan kaynaklar"
                              : "Bulunan kaynaklar"}
                          </p>
                          <div className="answer-source-row">{shown.map(sourceButton)}</div>
                          <details className="source-more">
                          <summary>Kaynak ayrıntıları</summary>
                          <fieldset className="answer-compare">
                            <legend>Karşılaştırmaya ekle</legend>
                            {shown.map(compareCheck)}
                          </fieldset>
                          {rest.length > 0 && (
                            <details>
                              <summary>{rest.length} diğer kaynak</summary>
                              {rest.map((e) => (
                                <div key={e.id} className="answer-source-group">
                                  {sourceButton(e)}
                                  {compareCheck(e)}
                                </div>
                              ))}
                            </details>
                          )}
                          {t.retrieval && (
                            <details className="retrieval-detail">
                              <summary>Arama kapsamı</summary>
                              <p>
                                {t.retrieval.searched.length} hazır materyalde
                                arandı · {evidence.length} kaynak bulundu ·{" "}
                                {used.length} kaynak modelin doğrulanabilen
                                atıflarında kullanıldı.
                              </p>
                              {t.retrieval.searched.map((m) => (
                                <p key={m.id}>
                                  {m.kind} · {m.title}
                                </p>
                              ))}
                            </details>
                          )}
                          <WhyFound evidence={evidence} />
                          </details>
                        </div>
                        </div>
                      )}
                      {(hasSteps(t) || t.steps_status === "PENDING" || evidence.length > 0) && (
                        <div className="answer-secondary">
                          {evidence.length > 0 && (
                            <button
                              type="button"
                              className="board-show"
                              data-variant="text"
                              aria-expanded={!!openSources[i]}
                              onClick={() => setOpenSources((o) => ({ ...o, [i]: !o[i] }))}
                            >
                              {openSources[i] ? "Kaynakları gizle" : `Kaynaklar · ${shown.length}`}
                            </button>
                          )}
                          {(hasSteps(t) || t.steps_status === "PENDING") && (
                            <button
                              type="button"
                              className="board-show"
                              data-variant="text"
                              disabled={t.steps_status === "PENDING"}
                              title={t.steps_status === "PENDING" ? "Tahta adımları hazırlanıyor" : "Cevabı tahtada anlat"}
                              onClick={() => showTurnOnBoard(t)}
                            >
                              {t.steps_status === "PENDING" ? "Tahta hazırlanıyor…" : "Tahtada anlat"}
                            </button>
                          )}
                          {evidence.length > 0 && (
                            <LessonVideoControls
                              courseId={courseId}
                              pages={pagesFromEvidence(t.evidence, materials)}
                              question={t.question || ""}
                              answerText={t.answer || ""}
                              onOpenPage={openChapterPage}
                            />
                          )}
                          {evidence.length > 0 && (
                            <AnswerMoreMenu
                              items={[
                                { label: "Ayrıntılı açıkla", disabled: busy, onSelect: () => ask(null, t, "detailed") },
                                { label: "Kısaca açıkla", disabled: busy, onSelect: () => ask(null, t, "short") },
                                { label: "Örnek göster", disabled: busy, onSelect: () => ask(null, t, "example") },
                                { label: "Adım adım", disabled: busy, onSelect: () => ask(null, t, "step_by_step") },
                                {
                                  label: "Alıştırma yap",
                                  onSelect: () => navigate(`/dersler/${courseId}/alistirma`, {
                                    topic: t.question,
                                    ...(selected ? { materialId: selected.id, materialTitle: selected.title } : {}),
                                  }),
                                },
                              ]}
                            />
                          )}
                        </div>
                      )}
                      {t.note && (
                        <details className="answer-note">
                          <summary>Yanıt hakkında</summary>
                          <p>{t.note}</p>
                        </details>
                      )}
                    </div>
                  </article>
                );
              })}
              {busy && draft && (
                <div className="answer-draft" aria-label="Yazılmakta olan cevap">
                  <p className="answer-draft-note">Taslak · henüz kaynakla kontrol edilmedi</p>
                  <p className="answer-draft-text">{draft}</p>
                </div>
              )}
              {busy && (
                <p role="status" className="assistant-thinking">
                  {draft ? "Cevap yazılıyor…" : "Kaynaklar inceleniyor…"}
                </p>
              )}
            </div>
  );
}
