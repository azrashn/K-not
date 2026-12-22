import { useEffect, useRef, useState } from "react";
import { api } from "../../api/endpoints";
import { videoErrorText } from "../../lib/video";
import { loadLocalVoice } from "../../lib/local-voice";
import { hasSteps } from "../../lib/board/content";

// Konuşma: sorular, cevaplar, geçmiş, tahta görünümü.
export function useConversation({ courseId, selected, source, viewport, references, requestScope, videoId, player, watch, setError, activeRequest }) {
  const [question, setQuestion] = useState(""),
    [turns, setTurns] = useState([]),
    [freshAnswer, setFreshAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [chats, setChats] = useState([]),
    [chatId, setChatId] = useState(null),
    [chatLoading, setChatLoading] = useState(false);
  const [retryRequest, setRetryRequest] = useState(null);
  // Tahtada anlatılan cevap (steps taşıyorsa); yoksa çalışma alanı eskisi gibi.
  const [boardTurn, setBoardTurn] = useState(null);
  // Orta alanda tahta mı yazılı anlatım mı görünsün (öğrenci istediği an yazılı metne dönebilir).
  const [textView, setTextView] = useState(false);
  // Başlıkta, o an ekranda görünen cevabın sorusu ve araçları durur.
  const [activeTurn, setActiveTurn] = useState(0);
  const [toolbarEl, setToolbarEl] = useState(null);
  const [boardSpeaks, setBoardSpeaks] = useState(false);
  const chatScroll = useRef(null);
  useEffect(() => {
    if (boardTurn) setTextView(false);
  }, [boardTurn]);
  const boardVisible = !!boardTurn && !textView;
  useEffect(() => {
    let alive = true;
    loadLocalVoice().then((s) => {
      if (alive) setBoardSpeaks(s.available);
    });
    return () => {
      alive = false;
    };
  }, []);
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
  // En son tahtada anlatılabilen cevap ("Tahtada göster" düğmesi bunu açar).
  const lastBoardable = [...turns].reverse().find((t) => hasSteps(t)) || null;
  const boardPending = turns[turns.length - 1]?.steps_status === "PENDING";
  const shownTurn = boardVisible ? boardTurn : turns[Math.min(activeTurn, turns.length - 1)] || null;
  function showTurnOnBoard(t) {
    setBoardTurn(t);
    setTextView(false);
  }
  function showOnBoard() {
    const target = shownTurn && hasSteps(shownTurn) ? shownTurn : boardTurn || lastBoardable;
    if (!target) return;
    setBoardTurn(target);
    setTextView(false);
  }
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
  async function ask(
    event,
    explainTurn,
    responseMode = "default",
    retryPayload = null,
    attached = "",
  ) {
    event?.preventDefault();
    const typed = question.trim();
    const text =
      retryPayload?.question ||
      (explainTurn
        ? explainTurn.question
        : typed && attached
          ? `${typed}\n\n${attached}`.slice(0, 2000)
          : typed);
    if (!text || busy) return;
    const abort = new AbortController();
    activeRequest.current = abort;
    setBusy(true);
    setError("");
    let submitted = null;
    let poll = null;
    setDraft("");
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
            : viewport?.region || (!videoId && viewport?.selected_text)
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
                ...(viewport?.region ? { region: viewport.region } : {}),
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
      // Cevap yazılırken taslağı okunur; bitince yerine kontrol edilmiş cevap gelir.
      const draftId = api.knowledgeDraft ? globalThis.crypto?.randomUUID?.() : undefined;
      if (draftId)
        poll = setInterval(async () => {
          try {
            const next = await api.knowledgeDraft(courseId, draftId, abort.signal);
            if (!abort.signal.aborted && poll && next?.text) setDraft(next.text);
          } catch {
            /* taslak yalnızca ara görünümdür; gelmezse cevap yine gelir */
          }
        }, 700);
      const answer = await api.knowledgeAnswer(
        courseId,
        draftId ? { ...submitted, draft_id: draftId } : submitted,
        abort.signal,
      );
      if (!abort.signal.aborted) {
        setRetryRequest(null);
        setTurns((old) => [...old.slice(-49), answer]);
        setFreshAnswer(answer);
        // Cevap önce yazılı gelir; tahta yalnızca "Tahtada anlat" ile açılır.
        setBoardTurn(null);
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
      clearInterval(poll);
      poll = null;
      if (activeRequest.current === abort) {
        setBusy(false);
        setDraft("");
      }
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
  function newChat() {
    activeRequest.current?.abort();
    setBusy(false);
    setTurns([]);
    setBoardTurn(null);
    setChatId(null);
    setRetryRequest(null);
    sessionStorage.removeItem(`knot.chat.${courseId}`);
  }
  return {
    question, setQuestion, turns, setTurns, freshAnswer, busy, chats, chatId, chatLoading, retryRequest,
    draft, boardTurn, setBoardTurn, textView, setTextView, boardSpeaks, toolbarEl, setToolbarEl, chatScroll, autoSpoken,
    boardVisible, onChatScroll, lastBoardable, boardPending, shownTurn, showOnBoard, showTurnOnBoard, openChat, ask, newChat,
  };
}
