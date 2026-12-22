import { splitAttached } from "../../lib/region";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Voice from "../../components/Voice";
import LessonVideoControls from "../../components/LessonVideo";
import { pagesFromEvidence } from "../../lib/lesson-video";
import { hasSteps } from "../../lib/board/content";
import { CopyButton, shownSources } from "./helpers";
import AnswerText from "../../components/AnswerText";
import { isExcerpt } from "../../lib/answer-labels";
import { locationLabel } from "../../lib/source-label";
import Thread from "./Thread";
import Composer from "./Composer";
import ToolsGrid from "./ToolsGrid";
const StepBoard = lazy(() => import("../../components/board/StepBoard"));

// Sağ sütun: [Sohbet] [Araçlar]. Soru kutusu cevapların hemen altında, aynı sütunda.
export default function AssistantPanel({
  asideRef, boardVisible, setTextView, boardPending, boardTurn, lastBoardable, showOnBoard, setToolbarEl,
  shownTurn, turns, freshAnswer, autoSpoken, boardSpeaks, setError, courseId, toolbarEl, openBoardSource,
  chats, chatId, busy, chatLoading, openChat, newChat, navigate, selected, question, shownPage, openChapterPage,
  openEvidence, threadProps, composerProps, showTurnOnBoard,
}) {
  const [tab, setTab] = useState("sohbet");
  const [answerOpen, setAnswerOpen] = useState(false);
  // Cevap sohbet panelinde kalır; ortadaki geniş görünüm yalnız "Cevabı büyüt" ile açılır.
  // Yeni bir soruyla gelen cevap, açık kalmış geniş görünümü de kapatır.
  useEffect(() => {
    if (busy) setAnswerOpen(false);
  }, [busy]);
  const sheetTurn = answerOpen && !boardVisible ? shownTurn : null;
  // Soru gönderilince ya da bir kaynak açılınca sohbet görünür kalır.
  useEffect(() => {
    if (busy) setTab("sohbet");
  }, [busy]);
  const chat = tab === "sohbet";
  // "Bu sayfayı kısaca anlat": açık kaynağa kısa biçimde sorulan olağan soru.
  function quickExplain() {
    const { ask, viewport } = composerProps;
    const view = viewport?.kind === "page" || viewport?.kind === "slide" ? viewport : null;
    setTab("sohbet");
    // Sunucu, var olan sohbette yeni bir "kısa" soruyu reddeder (takip biçimi sayar): yeni sohbette sorulur.
    newChat();
    ask(null, null, "short", {
      question: "Bu sayfayı kısaca anlat.",
      response_mode: "short",
      scope: { mode: "active" },
      reference_mode: view ? "viewport" : "auto",
      active_material_id: selected.id,
      ...(view ? { viewport: view } : {}),
    });
  }
  return (
    <section ref={asideRef} className="learning-assistant" aria-label="Ortak öğrenme asistanı">
      <header className="assistant-head">
        <div className="assistant-tabs" role="tablist" aria-label="Asistan bölümleri">
          {[["sohbet", "Sohbet"], ["araclar", "Araçlar"]].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="assistant-actions">
          <details className="viewer-more assistant-more">
            <summary aria-label="Konuşma seçenekleri" title="Konuşma seçenekleri">⋮</summary>
            <div className="assistant-more-body">
              <label className="chat-history-label">
                Konuşma geçmişi
                <select
                  aria-label="Konuşma geçmişi"
                  value={chatId || ""}
                  disabled={busy || chatLoading}
                  onChange={(e) => (e.target.value ? openChat(e.target.value) : newChat())}
                >
                  <option value="">Yeni konuşma</option>
                  {chats.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
              </label>
              <button className="product-link" onClick={newChat} disabled={busy || chatLoading}>
                + Yeni konuşma
              </button>
            </div>
          </details>
        </div>
      </header>
      <div className="assistant-pane" hidden={!chat}>
        {!boardVisible && shownTurn && (
          <div key="voice-tools" className="assistant-tools">
            <Voice
              key={`voice-${turns.indexOf(shownTurn)}`}
              text={shownTurn.answer || ""}
              autoPlay={shownTurn === freshAnswer && !autoSpoken.current.has(shownTurn) && !(boardSpeaks && hasSteps(shownTurn))}
              onAutoPlay={() => autoSpoken.current.add(shownTurn)}
            />
            <CopyButton text={shownTurn.answer || ""} onError={() => setError("Yanıt kopyalanamadı.")} />
            <button
              type="button"
              className="board-control"
              aria-expanded={answerOpen}
              title="Cevabı ortadaki çalışma alanında geniş aç"
              onClick={() => setAnswerOpen((v) => !v)}
            >
              {answerOpen ? "Cevabı küçült" : "Cevabı büyüt"}
            </button>
            {(hasSteps(shownTurn) || shownTurn.steps_status === "PENDING") && (
              <button
                type="button"
                className="board-control"
                disabled={shownTurn.steps_status === "PENDING"}
                title={shownTurn.steps_status === "PENDING" ? "Tahta adımları hazırlanıyor" : "Cevabı ortadaki çalışma alanında tahtada anlat"}
                onClick={() => showTurnOnBoard(shownTurn)}
              >
                {shownTurn.steps_status === "PENDING" ? "Tahta hazırlanıyor…" : "Tahtada anlat"}
              </button>
            )}
            {(shownTurn.evidence || []).length > 0 && (
              <LessonVideoControls
                courseId={courseId}
                pages={pagesFromEvidence(shownTurn.evidence, threadProps.materials)}
                question={shownTurn.question || ""}
                answerText={shownTurn.answer || ""}
                onOpenPage={openChapterPage}
              />
            )}
          </div>
        )}
        <Thread boardVisible={false} sheetTurn={sheetTurn} {...threadProps} />
        <Composer {...composerProps} />
      </div>
      <div className="assistant-pane assistant-tools-pane" hidden={chat}>
        <ToolsGrid
          {...{ courseId, navigate, selected, question, turns, shownPage, openChapterPage, boardPending }}
          boardable={Boolean(boardTurn || lastBoardable)}
          onBoard={() => { setTab("sohbet"); showOnBoard(); }}
          onQuick={quickExplain}
          quickReady={Boolean(selected && selected.status === "READY" && !busy)}
        />
      </div>
      {answerOpen && !boardVisible && shownTurn && (
        <CenterSheet eyebrow="Cevap" title={splitAttached(shownTurn.question).typed || "Önceki soru"} closeLabel="Küçült" onClose={() => setAnswerOpen(false)}>
          <div className="answer-sheet">
            {isExcerpt(shownTurn) ? (
              <p className="answer-text answer-sheet-text">{shownTurn.answer}</p>
            ) : (
              <AnswerText
                className="answer-text answer-sheet-text"
                sentences={shownTurn.sentence_support}
                summary={shownTurn.sentence_support_summary}
                text={shownTurn.answer}
                onCite={(n) => {
                  const e = (shownTurn.evidence || []).find((x) => Number(x.n) === n);
                  if (e) void openEvidence(e);
                }}
              />
            )}
            {shownSources(shownTurn).length > 0 && (
              <details className="answer-sheet-sources">
                <summary>Kaynaklar · {shownSources(shownTurn).length}</summary>
                <ul>
                  {shownSources(shownTurn).map((e) => (
                    <li key={e.id}>
                      <button type="button" className="board-chip press" title={e.title} onClick={() => { setAnswerOpen(false); void openEvidence(e); }}>
                        [{e.n}] {e.title} · {locationLabel(e.location)}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </CenterSheet>
      )}
      {boardVisible && (
        <BoardSheet title={splitAttached(boardTurn.question).typed || "Önceki soru"} onClose={() => setTextView(true)}>
          <Suspense fallback={<p role="status" className="text-sm text-ink-2">Tahta yükleniyor…</p>}>
            <StepBoard
              steps={boardTurn.steps}
              evidence={boardTurn.evidence || []}
              onSource={openBoardSource}
              showSourceList={false}
            />
          </Suspense>
        </BoardSheet>
      )}
    </section>
  );
}

// Cevap ve tahta ortadaki geniş çalışma alanında açılan sekmelerdir; kapatınca materyale dönülür.
function CenterSheet({ eyebrow, title, closeLabel, onClose, children }) {
  const box = useRef(null);
  useEffect(() => {
    const back = document.activeElement;
    box.current?.querySelector("[data-autofocus]")?.focus({ preventScroll: true });
    if (box.current) box.current.scrollTop = 0;
    return () => back?.focus?.();
  }, []);
  const slot = typeof document !== "undefined" ? document.getElementById("center-panel-slot") : null;
  return createPortal(
    <div className={`lv-backdrop board-sheet-backdrop${slot ? " lv-in-center" : ""}`}>
      <section
        ref={box}
        className="lv-dialog board-sheet"
        aria-label={eyebrow}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      >
        <header>
          <div>
            <span className="product-eyebrow">{eyebrow}</span>
            <p className="board-sheet-q">{title}</p>
          </div>
          <button type="button" className="board-control" data-autofocus onClick={onClose}>{closeLabel}</button>
        </header>
        {children}
      </section>
    </div>,
    slot || document.body,
  );
}

// Tahta, dar sohbet sütununa sıkışmasın diye kendi geniş sekmesinde açılır; kapatınca yazılı cevaba dönülür.
function BoardSheet({ title, onClose, children }) {
  const box = useRef(null);
  useEffect(() => {
    const back = document.activeElement;
    box.current?.querySelector("[data-autofocus]")?.focus({ preventScroll: true });
    if (box.current) box.current.scrollTop = 0;
    return () => back?.focus?.();
  }, []);
  const slot = typeof document !== "undefined" ? document.getElementById("center-panel-slot") : null;
  return createPortal(
    <div className={`lv-backdrop board-sheet-backdrop${slot ? " lv-in-center" : ""}`} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section
        ref={box}
        className="lv-dialog board-sheet"
        aria-label="Tahtada anlatım"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      >
        <header>
          <div>
            <span className="product-eyebrow">Tahtada anlatım</span>
            <p className="board-sheet-q">{title}</p>
          </div>
          <button type="button" className="board-control" data-autofocus onClick={onClose}>Yazılı metne dön</button>
        </header>
        {children}
      </section>
    </div>,
    slot || document.body,
  );
}
