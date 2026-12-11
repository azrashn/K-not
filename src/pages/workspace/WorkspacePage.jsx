import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api/endpoints";
import { useApp } from "../../app/store";
import { PageFrame, Btn } from "../../components/ui";
import { MobileBar } from "../../components/PageBits";
import { useInShell, useHeadingTag } from "../../app/shell-context";
import { useVideoProgress } from "../../hooks/useVideoProgress";
import { videoErrorText } from "../../lib/video";
import { EmptyState, MaterialRename } from "../../components/ProductUI";
import { chapterLocation } from "../../lib/lesson-video";
import SelfCheck from "../../components/SelfCheck";
import { ClipboardText } from "@phosphor-icons/react";
import { loadLocalVoice } from "../../lib/local-voice";
import { rememberMaterial } from "../../lib/last-material";
import { useLimits } from "../../lib/limits";
import { uploadProblem } from "../../lib/upload-check";
import { hasSteps } from "../../lib/board/content";
import SourcesPanel from "./SourcesPanel";
import AssistantPanel from "./AssistantPanel";
import Reader from "./Reader";
import Composer from "./Composer";

export default function WorkspacePage({ courseId }) {
  const { navigate, takeIntent } = useApp();
  const inShell = useInShell(), Heading = useHeadingTag();
  const limits = useLimits();
  const [course, setCourse] = useState(null),
    [materials, setMaterials] = useState([]);
  const [selected, setSelected] = useState(null),
    [segments, setSegments] = useState([]),
    [source, setSource] = useState(null);
  const [url, setUrl] = useState(null),
    [question, setQuestion] = useState(""),
    [turns, setTurns] = useState([]),
    [freshAnswer, setFreshAnswer] = useState(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false);
  // Ders yoksa ya da öğrenci üye değilse çalışma alanı hiç çizilmez (soru kutusu, yükleme yok).
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true),
    [confirmDelete, setConfirmDelete] = useState(false);
  const [chats, setChats] = useState([]),
    [chatId, setChatId] = useState(null),
    [chatLoading, setChatLoading] = useState(false),
    [assistantOpen, setAssistantOpen] = useState(true),
    [selfCheckOpen, setSelfCheckOpen] = useState(false),
    [materialFilter, setMaterialFilter] = useState("");
  const selfCheckButton = useRef(null);
  useEffect(() => {
    if (selfCheckOpen) document.querySelector("#self-check-panel textarea")?.focus();
  }, [selfCheckOpen]);
  const [uploadMode, setUploadMode] = useState("document"),
    [link, setLink] = useState(""),
    [linkBusy, setLinkBusy] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [retryRequest, setRetryRequest] = useState(null);
  // Tahtada anlatılan cevap (steps taşıyorsa); yoksa çalışma alanı eskisi gibi.
  const [boardTurn, setBoardTurn] = useState(null);
  // Orta alanda tahta mı yazılı anlatım mı görünsün (öğrenci istediği an yazılı metne dönebilir).
  const [textView, setTextView] = useState(false);
  useEffect(() => {
    if (boardTurn) setTextView(false);
  }, [boardTurn]);
  const boardVisible = !!boardTurn && !textView;
  // Yerel ses kuruluysa tahtadaki hoca anlatır; o yanıt sohbette ayrıca otomatik okunmaz (iki ses üst üste binmez).
  const [boardSpeaks, setBoardSpeaks] = useState(false);
  useEffect(() => {
    let alive = true;
    loadLocalVoice().then((s) => {
      if (alive) setBoardSpeaks(s.available);
    });
    return () => {
      alive = false;
    };
  }, []);
  const viewerTop = useRef(null);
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
  // Başlıkta, o an ekranda görünen cevabın sorusu ve araçları durur.
  const [activeTurn, setActiveTurn] = useState(0);
  const [toolbarEl, setToolbarEl] = useState(null);
  const autoSpoken = useRef(new Set());
  useEffect(() => {
    setActiveTurn(Math.max(0, turns.length - 1));
  }, [turns.length]);
  function onChatScroll(e) {
    const box = e.currentTarget;
    const line = box.getBoundingClientRect().top + 48;
    let idx = 0;
    box.querySelectorAll(".chat-turn").forEach((a, i) => {
      if (a.getBoundingClientRect().top <= line) idx = i;
    });
    setActiveTurn((cur) => (cur === idx ? cur : idx));
  }
  const centerRef = useRef(null), sideRef = useRef(null), askRef = useRef(null);
  const [railOpen, setRailOpen] = useState(() => {
    try { return localStorage.getItem("knot-ws-rail") !== "0"; } catch { return true; }
  });
  function toggleRail() {
    setRailOpen((v) => {
      try { localStorage.setItem("knot-ws-rail", v ? "0" : "1"); } catch { /* yok say */ }
      return !v;
    });
  }
  const readLS = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* yok say */ } };
  const [cols, setCols] = useState(() => { const v = readLS("knot-ws-cols"); return v && v.c > 0 && v.s > 0 ? v : null; });
  const [askH, setAskH] = useState(() => { const v = readLS("knot-ws-ask"); return v > 0 ? v : null; });
  function resizeCols(next) {
    setCols(next);
    writeLS("knot-ws-cols", next);
  }
  function dragCols(e) {
    if (!centerRef.current || !sideRef.current) return;
    e.preventDefault();
    const c0 = centerRef.current.getBoundingClientRect().width, s0 = sideRef.current.getBoundingClientRect().width, x0 = e.clientX;
    const total = c0 + s0, min = 300;
    let latest = null;
    const move = (ev) => {
      const c = Math.min(total - min, Math.max(min, c0 + ev.clientX - x0));
      latest = { c, s: total - c };
      setCols(latest);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest) writeLS("knot-ws-cols", latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  function keyCols(e) {
    const d = e.key === "ArrowLeft" ? -32 : e.key === "ArrowRight" ? 32 : 0;
    if (!d || !centerRef.current || !sideRef.current) return;
    e.preventDefault();
    const c0 = centerRef.current.getBoundingClientRect().width, s0 = sideRef.current.getBoundingClientRect().width;
    const total = c0 + s0, c = Math.min(total - 300, Math.max(300, c0 + d));
    resizeCols({ c, s: total - c });
  }
  function dragAsk(e) {
    if (!askRef.current) return;
    e.preventDefault();
    const h0 = askRef.current.getBoundingClientRect().height, y0 = e.clientY;
    let latest = null;
    const move = (ev) => {
      latest = Math.round(Math.min(520, Math.max(120, h0 - (ev.clientY - y0))));
      setAskH(latest);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest) writeLS("knot-ws-ask", latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  function keyAsk(e) {
    const d = e.key === "ArrowUp" ? 32 : e.key === "ArrowDown" ? -32 : 0;
    if (!d || !askRef.current) return;
    e.preventDefault();
    const h = Math.round(Math.min(520, Math.max(120, askRef.current.getBoundingClientRect().height + d)));
    setAskH(h);
    writeLS("knot-ws-ask", h);
  }
  function resetSizes() {
    setCols(null);
    setAskH(null);
    try { localStorage.removeItem("knot-ws-cols"); localStorage.removeItem("knot-ws-ask"); } catch { /* yok say */ }
  }

  // En son tahtada anlatılabilen cevap ("Tahtada göster" düğmesi bunu açar).
  const lastBoardable = [...turns].reverse().find((t) => hasSteps(t)) || null;
  const boardPending = turns[turns.length - 1]?.steps_status === "PENDING";
  const shownTurn = boardVisible ? boardTurn : turns[Math.min(activeTurn, turns.length - 1)] || null;
  function showOnBoard() {
    const target = shownTurn && hasSteps(shownTurn) ? shownTurn : boardTurn || lastBoardable;
    if (!target) return;
    setBoardTurn(target);
    setTextView(false);
  }
  const [viewport, setViewport] = useState(null),
    [scopeMode, setScopeMode] = useState("course"),
    [selectedMaterials, setSelectedMaterials] = useState([]),
    [references, setReferences] = useState([]),
    [currentMs, setCurrentMs] = useState(0);
  const viewportChanged = useCallback((v) => setViewport(v), []);
  const requestScope = {
    mode: scopeMode,
    ...(scopeMode === "selected" ? { material_ids: selectedMaterials } : {}),
  };
  const intent = useRef(null),
    intentConsumed = useRef(false),
    chatScroll = useRef(null);
  const initialSeek = useRef(false);
  const [tab, setTab] = useState("sayfa");
  // Opening a page/video from a similar-explanation link changes only what is shown. The
  // conversation, references and scope stay as they are; the student is told and can go back.
  const [linkNotice, setLinkNotice] = useState(null);
  // Sekme başlığı dersin adını söyler (App yalnız sayfa türünü bilir).
  useEffect(() => {
    if (course?.name) document.title = `${course.name} — K-not`;
  }, [course?.name]);
  useEffect(() => {
    setLinkNotice((n) => (n && n.openedId === selected?.id ? n : null));
  }, [selected?.id]);
  useEffect(() => {
    setTab("sayfa");
  }, [selected?.id]);
  const input = useRef(null),
    player = useRef(null),
    activeRequest = useRef(null),
    previewRequest = useRef(null),
    pending = useRef(null);
  const videoId = selected?.kind === "VIDEO" ? selected.source_id : null;
  const watch = useVideoProgress(courseId, videoId, Boolean(videoId), player);
  useEffect(() => {
    if (!intentConsumed.current) {
      intent.current = takeIntent?.();
      intentConsumed.current = true;
    }
  }, [takeIntent]);
  useEffect(() => {
    const abort = new AbortController();
    api
      .conversations(courseId, abort.signal)
      .then((items) => {
        if (abort.signal.aborted) return;
        setChats(items);
        const saved = sessionStorage.getItem(`knot.chat.${courseId}`);
        if (saved && items.some((t) => t.id === saved)) void openChat(saved);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(videoErrorText(e));
      });
    return () => abort.abort();
  }, [courseId]);
  // Yeni yanıt gelince sohbet en alta atlamaz: yanıtın başı görünür kalır, okuma yukarıdan başlar.
  // Kaydedilmiş bir konuşma açılırken ise (çok sayıda yanıt birden) son yanıta inilir.
  useEffect(() => {
    const box = chatScroll.current;
    if (!box) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const behavior = reduce ? "auto" : "smooth";
    const last = turns.at(-1);
    if (last && last === freshAnswer) {
      const el = [...box.querySelectorAll(".chat-turn")].at(-1);
      if (el)
        box.scrollTo?.({
          top: el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 8,
          behavior,
        });
    } else {
      box.scrollTo?.({ top: box.scrollHeight, behavior: "auto" });
    }
  }, [turns.length]);
  useEffect(() => {
    if (!materials.length || !intent.current) return;
    const next = intent.current;
    intent.current = null;
    if (next.openSource) void openEvidence(next.openSource);
    else if (next.openPage?.materialId) {
      const m = materials.find((m) => m.id === next.openPage.materialId);
      if (m) void select(m, { page: next.openPage.page });
    }
    else if (next.resume?.materialId) {
      const m = materials.find((m) => m.id === next.resume.materialId);
      if (m) void select(m);
    }
  }, [materials]);
  async function openChat(id) {
    setChatLoading(true);
    setError("");
    try {
      const t = await api.conversation(courseId, id);
      setTurns(
        t.messages
          .filter((m) => m.role === "assistant")
          .map((m) => ({
            ...m.payload,
            message_id: m.id,
            chat_id: id,
            answer: m.content,
          })),
      );
      setChatId(id);
      setBoardTurn(null);
      sessionStorage.setItem(`knot.chat.${courseId}`, id);
    } catch (e) {
      setError(videoErrorText(e));
    } finally {
      setChatLoading(false);
    }
  }
  const refresh = useCallback(
    async (signal) => {
      const [c, m] = await Promise.all([
        api.course(courseId, signal),
        api.knowledgeMaterials(courseId, signal),
      ]);
      if (!signal?.aborted) {
        setCourse(c);
        setMaterials(m.materials);
        // The open source follows the list: a video opened while "İşleniyor" shows its player once ready.
        setSelected((s) => (s ? (m.materials.find((x) => x.id === s.id) ?? s) : s));
        setLoading(false);
      }
    },
    [courseId],
  );
  useEffect(() => {
    const abort = new AbortController();
    setMissing(false);
    refresh(abort.signal).catch((e) => {
      if (e.name !== "AbortError") {
        if (e.status === 403 || e.status === 404) setMissing(true);
        setError(videoErrorText(e));
        setLoading(false);
      }
    });
    return () => {
      abort.abort();
      activeRequest.current?.abort();
      previewRequest.current?.abort();
    };
  }, [courseId, refresh]);
  useEffect(() => {
    if (!videoId) return;
    const abort = new AbortController();
    let objectUrl;
    api
      .videoFile(courseId, videoId, abort.signal)
      .then((blob) => {
        if (!abort.signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setUrl({ id: videoId, value: objectUrl });
        }
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(videoErrorText(e));
      });
    return () => {
      abort.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [courseId, videoId]);
  useEffect(() => {
    if (
      videoId &&
      watch.progress &&
      player.current?.readyState >= 1 &&
      !initialSeek.current
    ) {
      player.current.currentTime =
        (pending.current ?? watch.progress.position_ms ?? 0) / 1000;
      initialSeek.current = true;
    }
  }, [videoId, watch.progress, url]);
  useEffect(() => {
    if (
      !materials.some(
        (m) => !["READY", "FAILED", "failed", "UNAVAILABLE"].includes(m.status),
      )
    )
      return;
    const timer = setInterval(() => refresh().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [materials, refresh]);
  async function select(material, target) {
    previewRequest.current?.abort();
    const abort = new AbortController();
    previewRequest.current = abort;
    if (selected?.id !== material.id) {
      setUrl(null);
      initialSeek.current = false;
    }
    setSelected(material);
    rememberMaterial(courseId, material.id);
    if (scopeMode === "active")
      setReferences((rs) => rs.filter((r) => r.material_id === material.id));
    setViewport(null);
    setCurrentMs(target?.location?.start_ms || 0);
    setSegments([]);
    setSource(null);
    setError("");
    setConfirmDelete(false);
    pending.current = target?.location?.start_ms ?? null;
    if (material.status !== "READY") return;
    try {
      const result = await api.knowledgePreview(
        courseId,
        material.id,
        abort.signal,
      );
      if (abort.signal.aborted) return;
      setSegments(result.segments);
      // `target.page`: Kapsam haritasından gelen sayfa (segment kimliği yok); o sayfanın ilk parçası açılır.
      const actual = target
        ? target.id
          ? result.segments.find((s) => s.id === target.id)
          : result.segments.find((s) => (s.location?.page ?? s.location?.slide) === target.page)
        : result.segments[0];
      if (target && !actual) {
        setError(
          "Kaynak güncellenmiş veya kaldırılmış. Soruyu yeniden gönder.",
        );
        return;
      }
      setSource(actual || null);
      void api
        .activity(courseId, {
          material_id: material.id,
          ...(actual ? { segment_id: actual.id } : {}),
        })
        .catch(() =>
          setError(
            "Çalışma konumu kaydedilemedi. Materyali yeniden seçerek deneyebilirsin.",
          ),
        );
      if (
        material.kind === "VIDEO" &&
        player.current?.readyState >= 1 &&
        url?.id === material.source_id
      ) {
        player.current.currentTime =
          (pending.current ?? watch.progress?.position_ms ?? 0) / 1000;
      }
    } catch (e) {
      if (e.name !== "AbortError") setError(videoErrorText(e));
    }
  }
  async function openEvidence(e) {
    try {
      const actual = await api.knowledgeSource(courseId, e.material_id, e.id);
      const material = materials.find((m) => m.id === e.material_id);
      if (!material) throw new Error("Material missing");
      await select(material, actual);
    } catch {
      setError(
        "Bu kaynak kaldırılmış veya güncellenmiş olabilir. Soruyu yeniden gönder.",
      );
      await refresh();
    }
  }
  const readTime = useCallback(
    () => Math.round((player.current?.currentTime || 0) * 1000),
    [],
  );
  async function openLink(link) {
    const material = materials.find((m) => m.id === link.material_id);
    if (!material) {
      setError("Bu kaynak kaldırılmış olabilir. Sayfayı yenileyip yeniden dene.");
      return;
    }
    const from = selected;
    const fromSource = source;
    await select(material, { id: link.source_id, location: link.location });
    setTab("sayfa");
    setLinkNotice({
      openedId: material.id,
      text: `${material.title} açıldı`,
      back: from
        ? {
            label: from.kind === "VIDEO" ? "Videoya dön" : "Belgeye dön",
            go: () => select(from, from.kind === "VIDEO" ? undefined : fromSource ? { id: fromSource.id, location: fromSource.location } : undefined),
          }
        : null,
    });
  }
  // A chapter of a lesson video opens its source page in the viewer.
  function openChapterPage(c) {
    const material = materials.find((m) => m.id === c.materialId);
    openLink({ material_id: c.materialId, location: chapterLocation(c, material) });
  }
  const readyOf = (kinds) => materials.some((m) => m.status === "READY" && kinds.includes(m.kind));
  const hasReadyVideo = readyOf(["VIDEO"]);
  const hasReadyDocument = readyOf(["PDF", "PPTX"]);
  const shownPage = viewport?.kind === "page" ? viewport.page : viewport?.kind === "slide" ? viewport.slide : null;
  async function upload(file) {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      if (/\.pdf$/i.test(file.name))
        await api.upload(courseId, file, { documentType: "notes" });
      else if (/\.(mp4|webm)$/i.test(file.name))
        await api.uploadVideo(courseId, file);
      else await api.knowledgeUpload(courseId, file);
      await refresh();
    } catch (e) {
      setError(videoErrorText(e));
    } finally {
      setUploading(false);
    }
  }
  // Birden çok dosya seçilirse sırayla yüklenir; her biri ayrı iş olarak kuyruğa girer.
  async function uploadMany(files) {
    const problems = files.map((f) => uploadProblem(f, uploadMode, limits)).filter(Boolean);
    const sendable = files.filter((f) => !uploadProblem(f, uploadMode, limits));
    for (const file of sendable) await upload(file);
    // Reddedilen dosyaların nedeni, gönderilenlerin hatalarından sonra da görünür kalsın.
    if (problems.length) setError(problems.join(" "));
  }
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
  async function ask(
    event,
    explainTurn,
    responseMode = "default",
    retryPayload = null,
  ) {
    event?.preventDefault();
    const text =
      retryPayload?.question ||
      (explainTurn ? explainTurn.question : question.trim());
    if (!text || busy) return;
    const abort = new AbortController();
    activeRequest.current = abort;
    setBusy(true);
    setError("");
    let submitted = null;
    try {
      await watch.flushForQuestion();
      const previous = explainTurn || turns.at(-1);
      const snapshot =
        responseMode !== "default" ? explainTurn?.resolved_context : null;
      const time =
        videoId && player.current
          ? Math.round(player.current.currentTime * 1000)
          : null;
      // A transcript click does not stay active after playback leaves that span.
      const liveSource =
        source?.id &&
        (time === null ||
          (source.location.start_ms <= time && time < source.location.end_ms));
      submitted = retryPayload || {
        question: text,
        scope:
          responseMode !== "default" && explainTurn?.retrieval?.scope
            ? explainTurn.retrieval.scope
            : requestScope,
        response_mode: responseMode,
        // Kullanıcı açıkça bir bölge/metin seçtiyse soru o seçime aittir: sözcüklerden tahmin edilmez.
        reference_mode:
          responseMode !== "default"
            ? "conversation"
            : !videoId && (viewport?.region || viewport?.selected_text)
              ? "viewport"
              : "auto",
        ...(references.length
          ? { explicit_source_ids: references.map((e) => e.id) }
          : {}),
        ...(videoId && player.current
          ? {
              viewport: {
                kind: "video",
                timestamp_ms: Math.round(player.current.currentTime * 1000),
                ...(liveSource && viewport?.selected_text
                  ? { selected_text: viewport.selected_text }
                  : {}),
              },
            }
          : viewport
            ? { viewport }
            : {}),
        ...(chatId ? { chat_id: chatId } : {}),
        ...(selected ? { active_material_id: selected.id } : {}),
        ...(liveSource ? { active_source_id: source.id } : {}),
        ...(videoId && player.current
          ? { current_time_ms: Math.round(player.current.currentTime * 1000) }
          : {}),
        ...(previous ? { conversation_id: previous.conversation_id } : {}),
        ...(explainTurn?.message_id
          ? { parent_message_id: explainTurn.message_id }
          : {}),
        ...(explainTurn && responseMode === "default"
          ? { explain_now: true }
          : {}),
        ...(snapshot
          ? {
              active_material_id: snapshot.active_material_id,
              viewport: snapshot.viewport,
              explicit_source_ids: snapshot.explicit_source_ids || [],
              ...(snapshot.source_ids?.[0]
                ? { active_source_id: snapshot.source_ids[0] }
                : {}),
            }
          : {}),
      };
      const answer = await api.knowledgeAnswer(
        courseId,
        submitted,
        abort.signal,
      );
      if (!abort.signal.aborted) {
        setRetryRequest(null);
        setTurns((old) => [...old.slice(-49), answer]);
        setFreshAnswer(answer);
        setBoardTurn(hasSteps(answer) ? answer : null);
        setChatId(answer.chat_id || null);
        void api
          .conversations(courseId)
          .then(setChats)
          .catch(() => {});
        if (answer.chat_id)
          sessionStorage.setItem(`knot.chat.${courseId}`, answer.chat_id);
        if (!explainTurn) setQuestion("");
        if (answer.steps_status === "PENDING") void loadBoardSteps(answer);
      }
    } catch (e) {
      if (e.name !== "AbortError") {
        setError(videoErrorText(e));
        setRetryRequest(submitted);
      }
    } finally {
      if (activeRequest.current === abort) setBusy(false);
    }
  }
  // Cevap ekranda; tahta adımları arkada hazırlanır. Görünüm öğrencinin elinden alınmaz:
  // adımlar gelince yalnızca "Tahtada göster" açılır.
  async function loadBoardSteps(answer) {
    let board;
    try {
      board = await api.knowledgeAnswerSteps(courseId, answer.conversation_id);
    } catch {
      board = { steps: [], steps_status: "NONE" };
    }
    const ready = { ...answer, ...board };
    if (autoSpoken.current.has(answer)) autoSpoken.current.add(ready);
    setTurns((old) => old.map((t) => (t === answer ? ready : t)));
    setFreshAnswer((t) => (t === answer ? ready : t));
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
  async function importLink(e) {
    e.preventDefault();
    setLinkBusy(true);
    setError("");
    try {
      await api.importVideoLink(courseId, link.trim());
      setLink("");
      await refresh();
    } catch (e) {
      setError(videoErrorText(e));
    } finally {
      setLinkBusy(false);
    }
  }
  function newChat() {
    activeRequest.current?.abort();
    setBusy(false);
    setTurns([]);
    setBoardTurn(null);
    setChatId(null);
    setRetryRequest(null);
    sessionStorage.removeItem(`knot.chat.${courseId}`);
  }
  function chooseSegment(s) {
    setSource(s);
    if (s?.location.kind === "video") {
      pending.current = s.location.start_ms;
      if (player.current?.readyState >= 1)
        player.current.currentTime = pending.current / 1000;
    }
    void api
      .activity(courseId, {
        material_id: selected.id,
        ...(s ? { segment_id: s.id } : {}),
      })
      .catch(() => setError("Çalışma konumu kaydedilemedi."));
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
