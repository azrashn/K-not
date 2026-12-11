import { lazy, Suspense, useEffect, useRef, useState } from "react";
import Voice from "../../components/Voice";
import SelfCheck from "../../components/SelfCheck";
import { hasSteps } from "../../lib/board/content";
import { CopyButton } from "./helpers";
import Thread from "./Thread";
import Composer from "./Composer";
import ToolsGrid from "./ToolsGrid";
const StepBoard = lazy(() => import("../../components/board/StepBoard"));

// Sağ sütun: [Sohbet] [Araçlar]. Soru kutusu cevapların hemen altında, aynı sütunda.
export default function AssistantPanel({
  asideRef, boardVisible, setTextView, boardPending, boardTurn, lastBoardable, showOnBoard, setToolbarEl,
  shownTurn, turns, freshAnswer, autoSpoken, boardSpeaks, setError, courseId, toolbarEl, openBoardSource,
  chats, chatId, busy, chatLoading, openChat, newChat, navigate, selected, question, shownPage, openChapterPage,
  openEvidence, threadProps, composerProps,
}) {
  const [tab, setTab] = useState("sohbet");
  const [selfCheckOpen, setSelfCheckOpen] = useState(false);
  const selfCheckButton = useRef(null), restoreFocus = useRef(false);
  useEffect(() => {
    if (selfCheckOpen) document.querySelector("#self-check-panel textarea")?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      selfCheckButton.current?.focus();
    }
  }, [selfCheckOpen]);
  function closeSelfCheck(focus) {
    restoreFocus.current = focus;
    setSelfCheckOpen(false);
  }
  // Soru gönderilince ya da bir kaynak açılınca sohbet görünür kalır.
  useEffect(() => {
    if (busy) setTab("sohbet");
  }, [busy]);
  const chat = tab === "sohbet";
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
          {chat && boardVisible && (
            <button className="board-show" data-variant="text" onClick={() => setTextView(true)}>
              Yazılı metne dön
            </button>
          )}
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
        {boardVisible && <div key="board-tools" className="assistant-tools board-tools" ref={setToolbarEl} />}
        {!boardVisible && shownTurn && (
          <div key="voice-tools" className="assistant-tools">
            <Voice
              key={`voice-${turns.indexOf(shownTurn)}`}
              text={shownTurn.answer || ""}
              autoPlay={shownTurn === freshAnswer && !autoSpoken.current.has(shownTurn) && !(boardSpeaks && hasSteps(shownTurn))}
              onAutoPlay={() => autoSpoken.current.add(shownTurn)}
            />
            <CopyButton text={shownTurn.answer || ""} onError={() => setError("Yanıt kopyalanamadı.")} />
          </div>
        )}
        {boardVisible && shownTurn && (
          <div className="active-question" key={`q-${turns.indexOf(shownTurn)}`} title={shownTurn.question || "Önceki soru"}>
            <span>SEN</span>
            <p>{shownTurn.question || "Önceki soru"}</p>
          </div>
        )}
        {boardVisible && (
          <section className="workspace-board center-board" aria-label="Tahtada anlatım">
            <div className="workspace-board-head">
              <div>
                <span className="product-eyebrow">Tahtada anlatım</span>
                <p>{boardTurn.question || "Önceki soru"}</p>
              </div>
            </div>
            <Suspense fallback={<p role="status" className="text-sm text-ink-2">Tahta yükleniyor…</p>}>
              <StepBoard
                steps={boardTurn.steps}
                evidence={boardTurn.evidence || []}
                onSource={openBoardSource}
                toolbarTarget={toolbarEl}
              />
            </Suspense>
          </section>
        )}
        <Thread boardVisible={boardVisible} {...threadProps} />
        <Composer {...composerProps} />
      </div>
      <div className="assistant-pane assistant-tools-pane" hidden={chat}>
        <div hidden={selfCheckOpen}>
          <ToolsGrid
            {...{ courseId, navigate, selected, question, turns, shownPage, openChapterPage, boardPending, selfCheckOpen, selfCheckButton }}
            boardable={Boolean(boardTurn || lastBoardable)}
            onBoard={() => { setTab("sohbet"); showOnBoard(); }}
            onSelfCheck={() => setSelfCheckOpen(true)}
          />
        </div>
        {/* Metin, panel kapalıyken de korunur (bileşen takılı kalır, yalnızca gizlenir). */}
        <section
          id="self-check-panel"
          className="self-check-panel"
          aria-label="Beni kontrol et"
          hidden={!selfCheckOpen}
          onKeyDown={(e) => { if (e.key === "Escape") closeSelfCheck(true); }}
        >
          <div className="self-check-head">
            <h2>Beni kontrol et</h2>
            <button type="button" className="product-link" onClick={() => closeSelfCheck(true)}>Kapat</button>
          </div>
          <p className="product-note">
            Konuyu kendi cümlelerinle yaz. Her iddia ders materyallerinle karşılaştırılır; puan verilmez.
          </p>
          <SelfCheck
            courseId={courseId}
            openSource={selected?.status === "READY" ? { id: selected.id, title: selected.title } : null}
            onOpenSource={(e) => {
              // Metin ve sonuç korunur; panel kapanır ki açılan kaynak görünsün.
              closeSelfCheck(false);
              return openEvidence(e);
            }}
          />
        </section>
      </div>
    </section>
  );
}
