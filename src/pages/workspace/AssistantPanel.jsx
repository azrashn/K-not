import { lazy, Suspense } from "react";
import Voice from "../../components/Voice";
import LessonVideoControls from "../../components/LessonVideo";
import { pagesFromEvidence } from "../../lib/lesson-video";
import { hasSteps } from "../../lib/board/content";
import { CopyButton } from "./helpers";
import Thread from "./Thread";
const StepBoard = lazy(() => import("../../components/board/StepBoard"));

// Anlatım sütunu: başlık araçları, tahta ve konuşma.
export default function AssistantPanel({
  centerRef, boardVisible, setTextView, boardPending, boardTurn, lastBoardable, showOnBoard, setToolbarEl,
  shownTurn, turns, freshAnswer, autoSpoken, boardSpeaks, setError, courseId, materials, openChapterPage,
  toolbarEl, openBoardSource, threadProps,
}) {
  return (
          <section
            ref={centerRef}
            className="learning-assistant"
            aria-label="Ortak öğrenme asistanı"
          >
            <header>
              <div className="assistant-top">
                <span className="product-eyebrow">K-NOT öğretici asistan</span>
                <div className="assistant-actions">
                  {boardVisible ? (
                    <button className="board-show" data-variant="text" onClick={() => setTextView(true)}>
                      Yazılı metne dön
                    </button>
                  ) : (
                    <button
                      className="board-show"
                      disabled={boardPending || !(boardTurn || lastBoardable)}
                      title={boardPending ? "Tahta adımları hazırlanıyor" : boardTurn || lastBoardable ? "Cevabı tahtada anlat" : "Tahtada anlatılabilir bir cevap yok"}
                      onClick={showOnBoard}
                    >
                      {boardPending ? "Tahta hazırlanıyor…" : "Tahtada göster"}
                    </button>
                  )}
                </div>
              </div>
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
                  <LessonVideoControls
                    courseId={courseId}
                    pages={pagesFromEvidence(shownTurn.evidence, materials)}
                    question={shownTurn.question || ""}
                    answerText={shownTurn.answer || ""}
                    onOpenPage={openChapterPage}
                  />
                </div>
              )}
              {/* Yazılı görünümde soru zaten sohbet balonunda: başlıkta ikinci kez çizilmez. */}
              {boardVisible && shownTurn && (
                <div className="active-question" key={`q-${turns.indexOf(shownTurn)}`} title={shownTurn.question || "Önceki soru"}>
                  <span>SEN</span>
                  <p>{shownTurn.question || "Önceki soru"}</p>
                </div>
              )}
            </header>
            {boardVisible && (
              <section className="workspace-board center-board" aria-label="Tahtada anlatım">
                <div className="workspace-board-head">
                  <div>
                    <span className="product-eyebrow">Tahtada anlatım</span>
                    <p>{boardTurn.question || "Önceki soru"}</p>
                  </div>
                </div>
                <Suspense fallback={<p role="status" className="text-sm text-ink-2">Tahta yükleniyor…</p>}><StepBoard
                  steps={boardTurn.steps}
                  evidence={boardTurn.evidence || []}
                  onSource={openBoardSource}
                  toolbarTarget={toolbarEl}
                /></Suspense>
              </section>
            )}
            <Thread boardVisible={boardVisible} {...threadProps} />
          </section>
  );
}
