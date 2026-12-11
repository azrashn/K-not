import { useEffect, useRef, useState } from "react";
import { api } from "../../api/endpoints";
import { useApp } from "../../app/store";
import { PageFrame, Btn } from "../../components/ui";
import { MobileBar } from "../../components/PageBits";
import { useInShell, useHeadingTag } from "../../app/shell-context";
import { videoErrorText } from "../../lib/video";
import { EmptyState, MaterialRename } from "../../components/ProductUI";
import SelfCheck from "../../components/SelfCheck";
import { ClipboardText } from "@phosphor-icons/react";
import { useLimits } from "../../lib/limits";
import SourcesPanel from "./SourcesPanel";
import AssistantPanel from "./AssistantPanel";
import Reader from "./Reader";
import Composer from "./Composer";

import { useMaterials } from "./useMaterials";
import { useReader } from "./useReader";
import { useConversation } from "./useConversation";
import { useLayout } from "./useLayout";

export default function WorkspacePage({ courseId }) {
  const { navigate, takeIntent } = useApp();
  const inShell = useInShell(), Heading = useHeadingTag();
  const limits = useLimits();
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(true),
    [selfCheckOpen, setSelfCheckOpen] = useState(false),
    [materialFilter, setMaterialFilter] = useState("");
  const [renaming, setRenaming] = useState(null);
  const [scopeMode, setScopeMode] = useState("course"),
    [selectedMaterials, setSelectedMaterials] = useState([]),
    [references, setReferences] = useState([]);
  const requestScope = {
    mode: scopeMode,
    ...(scopeMode === "selected" ? { material_ids: selectedMaterials } : {}),
  };
  const input = useRef(null),
    player = useRef(null),
    activeRequest = useRef(null),
    previewRequest = useRef(null),
    pending = useRef(null);
  const selfCheckButton = useRef(null);
  useEffect(() => {
    if (selfCheckOpen) document.querySelector("#self-check-panel textarea")?.focus();
  }, [selfCheckOpen]);
  useEffect(() => {
    const close = (e) => {
      document.querySelectorAll(".viewer-more[open], .voice-settings[open]").forEach((d) => {
        if (!d.contains(e.target)) d.removeAttribute("open");
      });
    };
    const esc = (e) => {
      if (e.key === "Escape") document.querySelectorAll(".viewer-more[open], .voice-settings[open]").forEach((d) => d.removeAttribute("open"));
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  const { course, materials, uploading, setUploading, missing, loading, uploadMode, setUploadMode, link, setLink, linkBusy, refresh, upload, uploadMany, importLink } =
    useMaterials({ courseId, limits, setError, setSelected, activeRequest, previewRequest });
  const {
    segments, setSegments, source, setSource, url, confirmDelete, setConfirmDelete, viewport, setViewport, currentMs, setCurrentMs,
    initialSeek, viewerTop, tab, setTab, linkNotice, setLinkNotice, videoId, watch, viewportChanged, select, openEvidence, readTime,
    openLink, openChapterPage, hasReadyVideo, hasReadyDocument, shownPage, chooseSegment,
  } = useReader({ courseId, materials, refresh, setError, selected, setSelected, scopeMode, setReferences, takeIntent, player, pending, previewRequest });
  const {
    question, setQuestion, turns, setTurns, freshAnswer, busy, chats, chatId, chatLoading, retryRequest,
    boardTurn, setBoardTurn, textView, setTextView, boardSpeaks, toolbarEl, setToolbarEl, chatScroll, autoSpoken,
    boardVisible, onChatScroll, lastBoardable, boardPending, shownTurn, showOnBoard, openChat, ask, newChat,
  } = useConversation({ courseId, selected, source, viewport, references, requestScope, videoId, player, watch, setError, activeRequest });
  const { centerRef, sideRef, askRef, railOpen, toggleRail, cols, askH, dragCols, keyCols, dragAsk, keyAsk, resetSizes } = useLayout();
  async function retrySelected() {
    setUploading(true);
    try {
      if (selected.kind === "PDF") await api.retry(selected.source_id);
      else await api.retryVideo(courseId, selected.source_id);
      await refresh();
    } catch (e) {
      setError(videoErrorText(e));
    } finally {
      setUploading(false);
    }
  }
  async function remove() {
    if (!selected) return;
    setUploading(true);
    try {
      if (selected.kind === "PDF") await api.remove(selected.source_id);
      else if (selected.kind === "VIDEO")
        await api.removeVideo(courseId, selected.source_id);
      else await api.knowledgeRemove(courseId, selected.id);
      setSelected(null);
      setSelectedMaterials((ids) => ids.filter((id) => id !== selected.id));
      setReferences((rs) => rs.filter((r) => r.material_id !== selected.id));
      if (
        scopeMode === "active" ||
        (scopeMode === "selected" &&
          selectedMaterials.every((id) => id === selected.id))
      )
        setScopeMode("course");
      setSource(null);
      setSegments([]);
      setConfirmDelete(false);
      setTurns([]);
      setBoardTurn(null);
      await refresh();
    } catch (e) {
      setError(videoErrorText(e));
    } finally {
      setUploading(false);
    }
  }
  const hasReadyMaterial = materials.some((m) => m.status === "READY");
  const canSend =
    !busy &&
    !chatLoading &&
    Boolean(question.trim()) &&
    !(scopeMode === "selected" && !selectedMaterials.length) &&
    !(scopeMode === "active" && !selected) &&
    materials.some((m) => m.status === "READY");
  // Tahtadaki kaynak: kanıtsa materyali o yerde açar, yalnızca zamansa açık videoyu o ana götürür.
  async function openBoardSource(item) {
    if (item.evidence?.material_id) await openEvidence(item.evidence);
    else if (Number.isFinite(item.ms) && videoId && player.current) {
      player.current.currentTime = item.ms / 1000;
      setCurrentMs(item.ms);
    }
    viewerTop.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }


  if (missing)
    return (
      <PageFrame max="max-w-[110rem]" className="learning-page">
        <MobileBar />
        <EmptyState
          title="Bu ders bulunamadı"
          action={
            <Btn onClick={() => navigate("/dersler")}>Derslerime dön</Btn>
          }
        >
          Ders silinmiş olabilir ya da bu derse erişim yetkin yok.
        </EmptyState>
      </PageFrame>
    );

  return (
    <PageFrame max="max-w-[110rem]" className="learning-page">
      <MobileBar />
      <header className="workspace-heading">
        <div>
          {!inShell && (
            <button className="product-link" onClick={() => navigate("/dersler")}>
              ← Derslerin
            </button>
          )}
          <Heading>{course?.name || "Ders çalışma alanı"}</Heading>
          {hasReadyMaterial && <span className="title-note" aria-hidden>masan hazır</span>}
          <p>Materyalini incele. Aynı bağlamda sor, öğren ve uygula.</p>
        </div>
        <div className="product-actions">
          <button
            className="product-link"
            onClick={() =>
              navigate(`/dersler/${courseId}/alistirma`, {
                topic: question || turns.at(-1)?.question,
                ...(selected ? { materialId: selected.id, materialTitle: selected.title } : {}),
              })
            }
          >
            Alıştırma yap ↗
          </button>
          <button className="product-link" onClick={() => navigate(`/dersler/${courseId}/ilerleme`)}>
            Kapsam haritası ↗
          </button>
          <button
            type="button"
            className="workspace-toggle self-check-open"
            aria-expanded={selfCheckOpen}
            aria-controls="self-check-panel"
            ref={selfCheckButton}
            onClick={() => setSelfCheckOpen((v) => !v)}
          >
            <ClipboardText size={14} weight="bold" aria-hidden="true" />
            Beni kontrol et
          </button>
          <button
            className="workspace-toggle"
            aria-expanded={assistantOpen}
            onClick={() => setAssistantOpen((v) => !v)}
          >
            {assistantOpen ? "Asistanı daralt" : "Asistanı aç"}
          </button>
        </div>
      </header>
      {/* Metin, panel kapalıyken de korunur (bileşen takılı kalır, yalnızca gizlenir). */}
      <section
        id="self-check-panel"
        className="self-check-panel"
        aria-label="Beni kontrol et"
        hidden={!selfCheckOpen}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setSelfCheckOpen(false);
            selfCheckButton.current?.focus();
          }
        }}
      >
        <div className="self-check-head">
          <h2>Beni kontrol et</h2>
          <button type="button" className="product-link" onClick={() => { setSelfCheckOpen(false); selfCheckButton.current?.focus(); }}>
            Kapat
          </button>
        </div>
        <p className="product-note">
          Konuyu kendi cümlelerinle yaz. Her iddia ders materyallerinle karşılaştırılır; puan verilmez.
        </p>
        <SelfCheck
          courseId={courseId}
          openSource={selected?.status === "READY" ? { id: selected.id, title: selected.title } : null}
          onOpenSource={(e) => {
            // Metin ve sonuç korunur; panel kapanır ki açılan kaynak görünsün.
            setSelfCheckOpen(false);
            return openEvidence(e);
          }}
        />
      </section>
      {error && (
        <p role="alert" className="product-error workspace-error">
          {error}
        </p>
      )}
      <div
        className={`workspace-grid ${assistantOpen ? "" : "assistant-closed"} ${railOpen ? "" : "rail-collapsed"}`}
        style={{
          ...(cols && assistantOpen ? { "--col-center": `${cols.c}fr`, "--col-side": `${cols.s}fr` } : {}),
          ...(railOpen ? {} : { "--rail-w": "46px" }),
        }}
      >
        <SourcesPanel
          {...{ railOpen, toggleRail, materials, uploadMode, setUploadMode, link, setLink, linkBusy, importLink,
            limits, uploading, input, uploadMany, materialFilter, setMaterialFilter, refresh, setError,
            scopeMode, setScopeMode, references, setReferences, selected, selectedMaterials, setSelectedMaterials,
            loading, select }}
        />
        {assistantOpen && (
          <AssistantPanel
            {...{ centerRef, boardVisible, setTextView, boardPending, boardTurn, lastBoardable, showOnBoard,
              setToolbarEl, shownTurn, turns, freshAnswer, autoSpoken, boardSpeaks, setError, courseId,
              materials, openChapterPage, toolbarEl, openBoardSource }}
            threadProps={{ onChatScroll, chatScroll, chatLoading, turns, hasReadyMaterial, selected, viewport,
              setQuestion, openEvidence, references, setReferences, scopeMode, setScopeMode, setSelectedMaterials,
              busy, ask, navigate, courseId }}
          />
        )}
        {assistantOpen && (
          <div
            className="col-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Anlatım ve kaynak genişliğini ayarla"
            tabIndex={0}
            title="Sürükle · çift tıkla sıfırla"
            onPointerDown={dragCols}
            onKeyDown={keyCols}
            onDoubleClick={resetSizes}
          />
        )}
        <div className="workspace-side" ref={sideRef}>
        <Reader
          {...{ courseId, selected, videoId, tab, setTab, segments, source, materials, viewerTop, linkNotice,
            setLinkNotice, uploading, retrySelected, setUploadMode, input, select, openLink, openEvidence,
            chooseSegment, viewportChanged, shownPage, hasReadyVideo, hasReadyDocument, openChapterPage, turns,
            url, player, watch, readTime, currentMs, setCurrentMs, initialSeek, pending, viewport, setViewport,
            setRenaming, setError, confirmDelete, setConfirmDelete, remove }}
        />
          {assistantOpen && (
            <div
              className="row-resizer"
              role="separator"
              aria-orientation="horizontal"
              aria-label="Kaynak ve soru alanı yüksekliğini ayarla"
              tabIndex={0}
              title="Sürükle · çift tıkla sıfırla"
              onPointerDown={dragAsk}
              onKeyDown={keyAsk}
              onDoubleClick={resetSizes}
            />
          )}
          {assistantOpen && (
            <section className="ask-panel" ref={askRef} style={askH ? { height: askH } : undefined} aria-label="Soru sor ve konuşma geçmişi">
              <div className="ask-head">
                <label className="chat-history-label">
              Konuşma geçmişi
              <select
                aria-label="Konuşma geçmişi"
                value={chatId || ""}
                disabled={busy || chatLoading}
                onChange={(e) =>
                  e.target.value ? openChat(e.target.value) : newChat()
                }
              >
                <option value="">Yeni konuşma</option>
                {chats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
                </label>
                <button className="product-link" onClick={newChat} disabled={busy || chatLoading}>
                  + Yeni konuşma
                </button>
              </div>
              <Composer {...{ ask, retryRequest, busy, question, setQuestion, canSend, selected, viewport, videoId, currentMs }} />
            </section>
          )}
        </div>
      </div>
      {renaming && (
        <MaterialRename
          courseId={courseId}
          material={renaming}
          onClose={() => setRenaming(null)}
          onSaved={(m) => {
            setSelected((s) => (s?.id === m.id ? { ...s, title: m.title } : s));
            setRenaming(null);
            void refresh();
          }}
        />
      )}
    </PageFrame>
  );
}
