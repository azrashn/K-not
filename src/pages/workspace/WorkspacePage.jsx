import { rememberFigure } from "../../lib/region";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api/endpoints";
import { useApp } from "../../app/store";
import { PageFrame, Btn } from "../../components/ui";
import { MobileBar } from "../../components/PageBits";
import { useInShell, useHeadingTag } from "../../app/shell-context";
import { videoErrorText } from "../../lib/video";
import { EmptyState, MaterialRename } from "../../components/ProductUI";
import { useLimits } from "../../lib/limits";
import SourcesPanel from "./SourcesPanel";
import AssistantPanel from "./AssistantPanel";
import Reader from "./Reader";

import { useMaterials } from "./useMaterials";
import { useReader } from "./useReader";
import { useConversation } from "./useConversation";
import { ASSISTANT_MAX, ASSISTANT_MIN, useLayout } from "./useLayout";

export default function WorkspacePage({ courseId }) {
  const { navigate, takeIntent } = useApp();
  const inShell = useInShell(), Heading = useHeadingTag();
  const limits = useLimits();
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(true),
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
  // "Ekrandan seçip sor": sohbetteki düğme okuyucuda bölge seçimini başlatır.
  const [picking, setPicking] = useState(false);
  const pickDone = useCallback(() => setPicking(false), []);
  // Çizilen alan sohbet kutusuna eklenir: küçük resmi ve içinden okunan yazı.
  const [clip, setClip] = useState(null);
  const clipRun = useRef(0);
  const dropClip = useCallback(() => {
    clipRun.current += 1;
    setClip(null);
  }, []);
  const takeClip = useCallback(
    async (image) => {
      const run = ++clipRun.current;
      if (!image) return setClip(null);
      setClip({ image, text: "", status: "reading", drawing: "", drawingStatus: "reading" });
      const data = image.slice(image.indexOf(",") + 1);
      const patch = (next) => {
        if (run === clipRun.current) setClip((old) => old && { ...old, ...next });
      };
      // Yazı birkaç saniyede gelir; çizim tarifi daha yavaştır, ayrı eklenir.
      await Promise.all([
        api.regionText(courseId, data)
          .then((r) => patch({ text: r?.text || "", status: "ready" }))
          .catch(() => patch({ status: "failed" })),
        api.regionDescribe?.(courseId, data)
          ?.then((r) => patch({ drawing: r?.description || "", drawingStatus: "ready" }))
          .catch(() => patch({ drawingStatus: "failed" })),
      ]);
    },
    [courseId],
  );
  // Başka materyale geçilince eski seçim soruya eklenmez.
  useEffect(() => dropClip(), [selected?.id, courseId, dropClip]);
  const startPick = () => {
    setTab("sayfa");
    setPicking(true);
  };
  const {
    question, setQuestion, turns, setTurns, freshAnswer, busy, chats, chatId, chatLoading, retryRequest,
    boardTurn, setBoardTurn, textView, setTextView, boardSpeaks, toolbarEl, setToolbarEl, chatScroll, autoSpoken,
    boardVisible, onChatScroll, lastBoardable, boardPending, shownTurn, showOnBoard, showTurnOnBoard, openChat, ask, newChat, draft,
  } = useConversation({ courseId, selected, source, viewport, references, requestScope, videoId, player, watch, setError, activeRequest });
  const { asideRef, railOpen, toggleRail, aw, awNow, dragCols, keyCols, resetSizes, compact, pane, setPane } = useLayout();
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
  // Seçilen alandan okunan yazı soruya eklenir; öğrenci neyin gittiğini sohbette görür.
  function askWithClip(event, explainTurn, mode = "default", retry = null) {
    const extra =
      !explainTurn && !retry
        ? [
            clip?.text && `Seçtiğim alandaki yazı: “${clip.text}”`,
            clip?.drawing && `Seçtiğim alandaki çizim (görüntü modelinin tarifi): ${clip.drawing}`,
          ].filter(Boolean).join("\n")
        : "";
    if (extra && clip?.drawing) rememberFigure(clip.drawing, clip.image);
    void ask(event, explainTurn, mode, retry, extra);
    if (!explainTurn && !retry && clip) dropClip();
  }
  const canSend =
    !busy &&
    !chatLoading &&
    Boolean(question.trim()) &&
    !(scopeMode === "selected" && !selectedMaterials.length) &&
    !(scopeMode === "active" && !selected) &&
    materials.some((m) => m.status === "READY");
  // <1024 px: bir kaynağı açan her eylem "Oku" bölmesine geçirir (geniş ekranda etkisiz).
  const goRead = () => setPane("oku");
  const selectRead = (m, t) => { goRead(); return select(m, t); };
  const openEvidenceRead = (e) => { goRead(); return openEvidence(e); };
  const openChapterRead = (c) => { goRead(); return openChapterPage(c); };
  // Tahtadaki kaynak: kanıtsa materyali o yerde açar, yalnızca zamansa açık videoyu o ana götürür.
  async function openBoardSource(item) {
    if (item.evidence?.material_id) await openEvidenceRead(item.evidence);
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

  const showAssistant = assistantOpen || compact;
  return (
    <PageFrame max="max-w-[110rem]" className="learning-page">
      <MobileBar />
      <header className={`workspace-heading${inShell ? " is-compact" : ""}`}>
        <div>
          {!inShell && (
            <button className="product-link" onClick={() => navigate("/dersler")}>
              ← Derslerin
            </button>
          )}
          {!inShell && <Heading>{course?.name || "Ders çalışma alanı"}</Heading>}
          {!inShell && hasReadyMaterial && <span className="title-note" aria-hidden>masan hazır</span>}
          <p>Materyalini incele. Aynı bağlamda sor, öğren ve uygula.</p>
        </div>
        <div className="product-actions">
          <button className="workspace-toggle" aria-expanded={assistantOpen} onClick={() => setAssistantOpen((v) => !v)}>
            {assistantOpen ? "Asistanı daralt" : "Asistanı aç"}
          </button>
        </div>
      </header>
      {error && (
        <p role="alert" className="product-error workspace-error">
          {error}
        </p>
      )}
      <div className="workspace-tabs" role="tablist" aria-label="Çalışma alanı bölümleri">
        {[["kaynaklar", "Kaynaklar"], ["oku", "Oku"], ["sor", "Sor"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pane === id} data-on={pane === id} onClick={() => setPane(id)}>
            {label}
          </button>
        ))}
      </div>
      <div
        className={`workspace-grid ${showAssistant ? "" : "assistant-closed"} ${railOpen ? "" : "rail-collapsed"}`}
        data-pane={pane}
        style={{
          ...(aw && showAssistant ? { "--col-assistant": `${aw}px` } : {}),
          ...(railOpen ? {} : { "--rail-w": "46px" }),
        }}
      >
        <SourcesPanel
          {...{ railOpen, toggleRail, materials, uploadMode, setUploadMode, link, setLink, linkBusy, importLink,
            limits, uploading, input, uploadMany, materialFilter, setMaterialFilter, refresh, setError,
            scopeMode, setScopeMode, references, setReferences, selected, selectedMaterials, setSelectedMaterials,
            loading }}
          select={selectRead}
        />
        <Reader
          {...{ courseId, selected, videoId, tab, setTab, segments, source, materials, viewerTop, linkNotice,
            setLinkNotice, uploading, retrySelected, setUploadMode, input, select, openLink, openEvidence,
            chooseSegment, viewportChanged, shownPage, hasReadyVideo, hasReadyDocument, openChapterPage, turns,
            url, player, watch, readTime, currentMs, setCurrentMs, initialSeek, pending, viewport, setViewport, picking,
            onPickDone: pickDone, onClip: takeClip, onClipClear: dropClip,
            setRenaming, setError, confirmDelete, setConfirmDelete, remove }}
        />
        {showAssistant && (
          <div
            className="col-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Okuma ve asistan genişliğini ayarla"
            aria-valuenow={awNow}
            aria-valuemin={ASSISTANT_MIN}
            aria-valuemax={ASSISTANT_MAX}
            aria-valuetext={`Asistan sütunu ${awNow} piksel`}
            tabIndex={0}
            title="Sürükle · ok tuşlarıyla ayarla · çift tıkla sıfırla"
            onPointerDown={dragCols}
            onKeyDown={keyCols}
            onDoubleClick={resetSizes}
          />
        )}
        {showAssistant && (
          <AssistantPanel
            {...{ asideRef, boardVisible, setTextView, boardPending, boardTurn, lastBoardable, showOnBoard,
              setToolbarEl, shownTurn, turns, freshAnswer, autoSpoken, boardSpeaks, setError, courseId,
              toolbarEl, openBoardSource, chats, chatId, busy, chatLoading, openChat, newChat, navigate,
              selected, question, shownPage }}
            openChapterPage={openChapterRead}
            showTurnOnBoard={showTurnOnBoard}
            openEvidence={openEvidenceRead}
            threadProps={{ onChatScroll, chatScroll, chatLoading, turns, hasReadyMaterial, selected, viewport,
              setQuestion, openEvidence: openEvidenceRead, references, setReferences, scopeMode, setScopeMode,
              setSelectedMaterials, busy, ask, navigate, courseId, materials, openChapterPage: openChapterRead,
              showTurnOnBoard, draft }}
            composerProps={{ ask: askWithClip, clip, onClipClear: dropClip, retryRequest, busy, question, setQuestion, canSend, selected, viewport, videoId, currentMs, onPick: startPick }}
          />
        )}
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
