import Choices from "../components/Choices";
import Flashcards from "../components/Flashcards";
import { useEffect, useMemo, useRef, useState } from "react";
import RichText, { RichInline } from "../components/RichText";
import KeyPoints from "../components/KeyPoints";
import { api } from "../api/endpoints";
import { useResource } from "../hooks/useApi";
import { useApp } from "../app/store";
import { useInShell } from "../app/shell-context";
import { PageFrame, Btn } from "../components/ui";
import { MobileBar } from "../components/PageBits";
import { PageTitle, EmptyState, ErrorState } from "../components/ProductUI";
import { videoErrorText } from "../lib/video";
import { HISTORY_FILTERS, filterHistory, historyLabel, summarizeHistory } from "../lib/quiz-history";
import { orderSetQuestions } from "../lib/quiz-set-order";
import { joinWrappedLines } from "../lib/quiz-text";
import { locationLabel } from "../lib/source-label";
import { DIFFICULTY_CHOICES, DIFFICULTY_NOTE, HARD_NOTE } from "../lib/difficulty";
const labels = {
  MULTIPLE_CHOICE: "Çoktan seçmeli",
  TRUE_FALSE: "Doğru / yanlış",
  CLOZE: "Boşluk doldurma",
  SHORT_ANSWER: "Kısa yanıt",
  OPEN: "Açık uçlu yansıtma",
  MATCHING: "Eşleştirme",
};
const KIND_HINTS = {
  MULTIPLE_CHOICE: "Şıklardan birini seç",
  TRUE_FALSE: "Cümle doğru mu, karar ver",
  CLOZE: "Eksik kelimeyi yaz",
  SHORT_ANSWER: "Bir iki cümleyle yanıtla",
  OPEN: "Kendi cümlelerinle anlat",
  MATCHING: "Terimleri eşleştir",
  MIXED: "Her türden sırayla",
};
const MODES = [
  ["quiz", "Soru çöz", "Kaynaktan soru hazırla, yanıtla, açıklamasını gör"],
  ["cards", "Bilgi kartları", "Soru-cevap kartlarını çevirerek tekrar et"],
];
// Sohbetteki sorunun tamamı konu alanına yazılmasın: ilk cümle, en fazla 80 karakter, kelime sınırında.
function shortTopic(text) {
  const first = String(text).trim().split(/(?<=[.?!])\s/)[0].replace(/[?!.]+$/, "");
  if (first.length <= 80) return first;
  const cut = first.slice(0, 80);
  return cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : 80) + "…";
}

/** A matching answer is the chosen option per sentence, "2,0,,1" while some are still empty. */
function matchingPicks(answer, n) {
  const parts = String(answer || "").split(",");
  return Array.from({ length: n }, (_, i) => parts[i] ?? "");
}

/** What the student sees first after answering: only what the answer key (or the matching) really says. */
function verdictOf(result, quiz) {
  if (result.matching) {
    const pairs = result.matching.correct_pairs || [];
    const right = pairs.filter(Boolean).length;
    if (result.score === 1 || (pairs.length && right === pairs.length)) return { tone: "ok", mark: "✓", text: "DOĞRU" };
    if (right > 0) return { tone: "part", mark: "◐", text: `${right} / ${pairs.length} DOĞRU` };
    return { tone: "no", mark: "✗", text: "YANLIŞ" };
  }
  if (result.score === 1) return { tone: "ok", mark: "✓", text: "DOĞRU" };
  if (result.suggestion?.verdict === "CORRECT") return { tone: "ok", mark: "✓", text: "DOĞRU GÖRÜNÜYOR" };
  if (result.suggestion?.verdict === "INCORRECT") return { tone: "no", mark: "✗", text: "YANLIŞ GÖRÜNÜYOR" };
  // A typed answer is compared word by word: "not matched" is said plainly, "wrong" only for a chosen option.
  if (result.score === 0) return quiz?.options?.length ? { tone: "no", mark: "✗", text: "YANLIŞ" } : { tone: "no", mark: "✗", text: "EŞLEŞMEDİ" };
  return null;
}
const sameText = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const statusTone = (item) => (item.status !== "ANSWERED" ? "wait" : item.latest_outcome === "CORRECT" ? "ok" : item.latest_outcome === "REVIEW_SOURCE" ? "no" : "part");

/** The form also offers "Karışık": the kinds in turn (one question is a multiple-choice one). */
const kindChoices = { ...labels, MIXED: "Karışık (türler sırayla)" };
/** 1 question comes back at once; 2-15 are a set written in the background (GET /quiz-sets/:id). */
const QUIZ_COUNTS = Array.from({ length: 15 }, (_, i) => i + 1);
const SET_POLL_MS = 2000;
export default function CourseQuiz({ courseId }) {
  const [cardsFor, setCardsFor] = useState("");
  const [mode, setMode] = useState("quiz");
  const { navigate, takeIntent } = useApp(),
    // In the course shell the course is already chosen: no course list is asked for and no selector shown.
    inShell = useInShell(),
    courses = useResource((signal) => (inShell ? Promise.resolve([]) : api.courses(signal)), [inShell]);
  const [course, setCourse] = useState(courseId || ""),
    [topic, setTopic] = useState(""),
    [kind, setKind] = useState("MULTIPLE_CHOICE"),
    [count, setCount] = useState(1),
    [difficulty, setDifficulty] = useState("medium"),
    [material, setMaterial] = useState("");
  // A quiz set: its summary with the questions made so far, and which one is open.
  const [quizSet, setQuizSet] = useState(null),
    [setIndex, setSetIndex] = useState(0);
  const [materials, setMaterials] = useState([]),
    [history, setHistory] = useState([]),
    [historyFilter, setHistoryFilter] = useState("all"),
    [quiz, setQuiz] = useState(null),
    [answer, setAnswer] = useState(""),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [scopeMode, setScopeMode] = useState("course"),
    [selectedMaterials, setSelectedMaterials] = useState([]),
    [watchedOnly, setWatchedOnly] = useState(false);
  const [examStyles, setExamStyles] = useState([]),
    [examStyleId, setExamStyleId] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false),
    [scopeNote, setScopeNote] = useState(""),
    [elapsed, setElapsed] = useState(0);
  const abortRef = useRef(null);
  // Which list entry (or bulk clearing) is waiting for "Evet, sil".
  const [confirming, setConfirming] = useState(null);
  const questionPane = useRef(null);
  const summary = summarizeHistory(history);
  // A set is one row: its questions are not listed one by one.
  const [sets, setSets] = useState([]);
  useEffect(() => {
    if (!course) return;
    let stopped = false;
    Promise.resolve(api.quizSets?.(course))
      .then((list) => !stopped && Array.isArray(list) && setSets(list))
      .catch(() => {});
    return () => { stopped = true; };
  }, [course, history]);
  const inSet = new Set(sets.flatMap((s) => s.quiz_ids));
  const visibleHistory = filterHistory(history, historyFilter).filter((q) => !inSet.has(q.id));
  const visibleSets = sets.filter((s) =>
    historyFilter === "answered" ? s.answered === s.total : historyFilter === "unanswered" ? s.answered < s.total : true);
  const consumed = useRef(false), requestEpoch = useRef(0);
  // Topic ideas: what was practised before and what the course materials are called.
  const suggestions = useMemo(() => {
    return [...new Set(history.slice(0, 3).map((h) => String(h.topic || "").trim()).filter(Boolean))]
      .filter((t) => t !== topic.trim());
  }, [history, topic]);
  // Görünür kaynak seçimi ile "Kaynak kapsamı" aynı durumu yazar; hiçbiri seçili değilse tüm ders.
  const readyMaterials = materials.filter((m) => m.status === "READY");
  const chosenSources = scopeMode === "selected" ? selectedMaterials : scopeMode === "active" && material ? [material] : [];
  const chooseSources = (ids) => {
    setSelectedMaterials(ids);
    setScopeMode(ids.length ? "selected" : "course");
  };
  const advancedSummary = [
    scopeMode === "course" ? "Tüm ders kaynakları" : scopeMode === "active" ? "Bir materyal" : `${selectedMaterials.length} materyal`,
    watchedOnly ? "izlenen bölümler" : null,
    examStyleId ? "sınav stili" : null,
  ].filter(Boolean).join(" · ");
  // Preparation can take minutes on a local model: show how long, and let the student stop waiting.
  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  function cancel() {
    requestEpoch.current += 1;
    abortRef.current?.abort();
    setBusy(false);
    setError("Hazırlama iptal edildi. Sunucu soruyu yine de tamamlayabilir; bittiyse “Önceki alıştırmalar” içinde görünür.");
  }
  useEffect(() => () => { requestEpoch.current += 1; }, []);
  // Stable order for the set being worked through (see lib/quiz-set-order.js).
  const setOrder = useRef({ id: null, ids: [] });
  if (setOrder.current.id !== (quizSet?.id ?? null)) setOrder.current = { id: quizSet?.id ?? null, ids: [] };
  const ordered = orderSetQuestions(setOrder.current.ids, quizSet?.questions);
  setOrder.current.ids = ordered.ids;
  const setQuestions = ordered.questions;
  const setRunning = quizSet?.status === "GENERATING";
  const sourceWarning = quiz?.source_warning || quizSet?.source_warning || "";
  // A set is written in the background: follow it until it is done, then refresh the history.
  useEffect(() => {
    if (!course || !quizSet?.id || quizSet.status !== "GENERATING") return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const next = await api.quizSet(course, quizSet.id);
        if (stopped) return;
        setQuizSet(next);
        if (next.status !== "GENERATING") api.quizzes(course).then((h) => !stopped && setHistory(h)).catch(() => {});
      } catch (e) {
        if (!stopped) setError(videoErrorText(e));
      }
    }, SET_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [course, quizSet?.id, quizSet?.status]);
  // The first question of a set opens as soon as it exists; the student need not wait for the rest.
  useEffect(() => {
    if (quizSet && !quiz && setQuestions[setIndex]) setQuiz(setQuestions[setIndex]);
  }, [quizSet, setIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  function openSetQuestion(i) {
    setSetIndex(i);
    setQuiz(setQuestions[i]);
    setResult(null);
    setAnswer("");
  }
  // Where the student stopped: the first question without an answer (the first one when all are done).
  function showSet(found) {
    const at = Math.max(0, found.questions.findIndex((q) => q.available && !q.answered));
    setOrder.current = { id: found.id, ids: found.questions.map((q) => q.id) };
    setQuizSet(found);
    setSetIndex(at);
    setQuiz(found.questions[at] || null);
    setResult(null);
    setAnswer("");
    setError("");
  }
  async function openSet(id, again = false) {
    const epoch = ++requestEpoch.current;
    try {
      const found = again ? await api.restartQuizSet(course, id) : await api.quizSet(course, id);
      if (epoch !== requestEpoch.current) return;
      showSet(found);
      // The list is long and the question sits at the top of the page.
      requestAnimationFrame(() => questionPane.current?.scrollIntoView?.({ block: "start" }));
      if (again) setSets(await api.quizSets(course));
    } catch (e) {
      if (epoch === requestEpoch.current) setError(videoErrorText(e));
    }
  }
  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;
    const intent = takeIntent?.();
    if (intent?.topic) setTopic(shortTopic(intent.topic));
    if (intent?.flashcards !== undefined) {
      setMode("cards");
      setCardsFor(intent.flashcards || "");
    }
    if (intent?.materialId) {
      // Started from the study screen: keep the quiz on the material the student was looking at.
      setScopeMode("active");
      setMaterial(intent.materialId);
      setAdvancedOpen(true);
      setScopeNote(`Çalışma ekranındaki materyalden başlatıldı${intent.materialTitle ? `: ${intent.materialTitle}` : ""}. Kapsamı “Gelişmiş ayarlar” içinden değiştirebilirsin.`);
    }
    if (intent?.quizId && courseId)
      api
        .quiz(courseId, intent.quizId)
        .then(setQuiz)
        .catch((e) => setError(videoErrorText(e)));
  }, [takeIntent, courseId]);
  useEffect(() => {
    if (!course) return;
    const abort = new AbortController();
    Promise.all([
      api.knowledgeMaterials(course, abort.signal),
      api.quizzes(course, abort.signal),
    ])
      .then(([m, h]) => {
        if (abort.signal.aborted) return;
        setMaterials(m.materials);
        setHistory(h);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(videoErrorText(e));
      });
    return () => abort.abort();
  }, [course]);
  useEffect(() => {
    if (!course) return;
    const abort = new AbortController();
    api
      .examStyles(course, abort.signal)
      .then((list) => {
        if (!abort.signal.aborted) setExamStyles(list);
      })
      .catch(() => {});
    return () => abort.abort();
  }, [course]);
  async function removeFromHistory(request) {
    setError("");
    try {
      await request();
      const next = await api.quizzes(course);
      setHistory(next);
      setSets((await api.quizSets?.(course)) || []);
      // The question on screen may be one of the deleted ones.
      if (quiz && !next.some((h) => h.id === quiz.id)) {
        requestEpoch.current += 1;
        setQuiz(null);
        setQuizSet(null);
        setResult(null);
        setAnswer("");
      }
    } catch (err) {
      setError(videoErrorText(err));
    } finally {
      setConfirming(null);
    }
  }
  async function start(e) {
    e?.preventDefault?.();
    const epoch = ++requestEpoch.current;
    setBusy(true);
    setQuiz(null);
    setQuizSet(null);
    setSetIndex(0);
    setError("");
    setResult(null);
    setAnswer("");
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const q = await api.createQuiz(course, {
        topic: topic.trim(),
        kind,
        scope:
          scopeMode === "selected"
            ? { mode: "selected", material_ids: selectedMaterials }
            : scopeMode === "active"
              ? { mode: "selected", material_ids: [material] }
              : { mode: "course" },
        watched_only: watchedOnly,
        ...(count > 1 ? { count } : {}),
        ...(examStyleId ? { exam_style_id: examStyleId } : {}),
        ...(difficulty !== "medium" ? { difficulty } : {}),
      }, controller.signal);
      if (epoch !== requestEpoch.current) return;
      if (q?.type === "quiz_set") setQuizSet(q);
      else setQuiz(q);
      const history = await api.quizzes(course);
      if (epoch === requestEpoch.current) setHistory(history);
    } catch (err) {
      if (epoch === requestEpoch.current) setError(videoErrorText(err));
    } finally {
      if (epoch === requestEpoch.current) setBusy(false);
    }
  }
  return (
    <PageFrame>
      <MobileBar />
      <PageTitle
        eyebrow="Kaynakla çalış, geri bildirim al"
        title="Alıştırmalar"
        note="bir deneme çöz"
        tone="lilac"
        actions={
          <>
            <button
              className="product-link"
              onClick={() => navigate("/sonuclar")}
            >
              Sonuçlarım →
            </button>
          </>
        }
      >
        Sorular ders kaynaklarına bağlanır. Geri bildirimden ilgili sayfa, slayt
        veya video bölümüne dönebilirsin.
      </PageTitle>
      {courses.error && <div className="product-error" role="alert">Dersler yüklenemedi. <button className="product-link" onClick={courses.reload}>Dersleri yeniden yükle</button></div>}
      <div className="quiz-modes">
        <Choices label="Nasıl çalışmak istersin?" variant="cards" value={mode} onChange={setMode} options={MODES} />
      </div>
      {mode === "cards" && !(course && materials.length > 0) && <p className="product-note">Kart çıkarmak için bu derste hazır bir materyal olmalı.</p>}
      {course && materials.length > 0 && (
        <div hidden={mode !== "cards"}>
        <Flashcards
          key={`${course}-${cardsFor}`}
          courseId={course}
          materials={materials}
          initial={cardsFor}
          onOpenSource={(m, location) => navigate(`/dersler/${course}/calis`, { openPage: { materialId: m.id, page: location?.page ?? location?.slide ?? 1 } })}
        />
        </div>
      )}
      {mode === "quiz" && (
      <div className="quiz-layout" data-idle={!quiz && !quizSet && !error && !busy}>
        <aside>
          <form
            className="product-panel product-form"
            onSubmit={start}
            onChange={() => setError("")}
          >
            <h2>Yeni alıştırma</h2>
            <div className="quiz-col">
            {!inShell && (
              <label>
                Ders
                <select
                  aria-label="Ders"
                  value={course}
                  onChange={(e) => {
                    requestEpoch.current += 1;
                    setCourse(e.target.value);
                    setBusy(false);
                    setAnswer("");
                    setMaterials([]);
                    setHistory([]);
                    setSelectedMaterials([]);
                    setQuiz(null);
                    setQuizSet(null);
                    setResult(null);
                    setMaterial("");
                  }}
                >
                  <option value="">Ders seç</option>
                  {courses.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Konu <small>(isteğe bağlı)</small>
              <input
                aria-label="Konu"
                disabled={busy}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                maxLength={200}
                placeholder="Boş bırakırsan karışık sorulur"
              />
            </label>
            {readyMaterials.length > 1 && (
              <Choices
                label="Kaynaklar (seçmezsen hepsinden)"
                multiple
                disabled={busy}
                value={chosenSources}
                onChange={chooseSources}
                options={readyMaterials.map((m) => [m.id, m.title])}
              />
            )}
            <Choices
              label="Soru türü"
              variant="cards"
              disabled={busy}
              value={kind}
              onChange={setKind}
              options={Object.entries(kindChoices).map(([id, label]) => [id, label, KIND_HINTS[id]])}
            />
            </div>
            <div className="quiz-col">
            <Choices
              label="Soru sayısı"
              variant="numbers"
              disabled={busy}
              value={String(count)}
              onChange={(v) => setCount(Number(v))}
              options={QUIZ_COUNTS.map((n) => [String(n), String(n)])}
            />
            {!topic.trim() && (
              <p className="product-note">
                {watchedOnly
                  ? "İzlenen bölümlerden soru için bir konu yaz."
                  : `Konu boşsa sorular ${scopeMode === "course" ? "tüm ders kaynaklarından" : scopeMode === "active" ? "seçili materyalden" : "seçtiğin materyallerden"} karışık hazırlanır.`}
              </p>
            )}
            {suggestions.length > 0 && (
              <div className="topic-suggestions" role="group" aria-label="Konu önerileri">
                {suggestions.map((t) => (
                  <button key={t} type="button" disabled={busy} onClick={() => setTopic(t)}>
                    {t}
                  </button>
                ))}
              </div>
            )}
            <Choices
              label="Zorluk"
              disabled={busy}
              value={difficulty}
              onChange={setDifficulty}
              options={Object.entries(DIFFICULTY_CHOICES)}
            />
            {difficulty !== "medium" && <p className="product-note">{DIFFICULTY_NOTE}{difficulty === "hard" && ` ${HARD_NOTE}`}</p>}
            {count > 1 && (
              <p className="product-note">
                Sorular arka planda tek tek hazırlanır; ilki hazır olunca çözmeye başlayabilirsin.
              </p>
            )}
            {scopeNote && <p className="product-note">{scopeNote}</p>}
            <div className="quiz-actions">
              <Btn
                type="submit"
                disabled={
                  busy ||
                  setRunning ||
                  !course ||
                  (watchedOnly && !topic.trim()) ||
                  (scopeMode === "active" && !material) ||
                  (scopeMode === "selected" && !selectedMaterials.length)
                }
              >
                {busy ? `Hazırlanıyor… ${elapsed} sn` : "Alıştırma hazırla"}
              </Btn>
              {busy && (
                <button type="button" className="product-link" onClick={cancel}>
                  İptal
                </button>
              )}
            </div>
            <details
              className="quiz-advanced"
              open={advancedOpen}
              onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
            >
              <summary>
                Gelişmiş ayarlar <small>{advancedSummary}</small>
              </summary>
            <label>
              Kaynak kapsamı
              <select
                aria-label="Kaynak kapsamı"
                disabled={busy}
                value={scopeMode}
                onChange={(e) => setScopeMode(e.target.value)}
              >
                <option value="course">Tüm ders kaynakları</option>
                <option value="active">Bir materyal</option>
                <option value="selected">Birden fazla materyal seç</option>
              </select>
            </label>
            {scopeMode === "active" && (
              <label>
                Materyal
                <select
                  aria-label="Alıştırma materyali"
                  disabled={busy}
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                >
                  <option value="">Materyal seç</option>
                  {materials
                    .filter((m) => m.status === "READY")
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.kind} · {m.title}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {scopeMode === "selected" && (
              <fieldset>
                <legend className="text-xs">Seçili kaynaklar</legend>
                {materials
                  .filter((m) => m.status === "READY")
                  .map((m) => (
                    <label className="reference-check" key={m.id}>
                      <input
                        type="checkbox"
                        disabled={busy}
                        aria-label={`${m.title} quiz kapsamına ekle`}
                        checked={selectedMaterials.includes(m.id)}
                        onChange={(e) =>
                          setSelectedMaterials((ids) =>
                            e.target.checked
                              ? [...ids, m.id]
                              : ids.filter((id) => id !== m.id),
                          )
                        }
                      />
                      {m.kind} · {m.title}
                    </label>
                  ))}
              </fieldset>
            )}
            <label className="reference-check">
              <input
                type="checkbox"
                disabled={busy}
                checked={watchedOnly}
                onChange={(e) => setWatchedOnly(e.target.checked)}
              />
              Yalnız izlediğim video bölümleri
            </label>
            {watchedOnly && (
              <p className="product-note">
                Yalnız tamamı izlenmiş gerçek video aralıkları kullanılır. İleri
                sarılan veya izleme kaydı olmayan bölüm dahil edilmez.
              </p>
            )}
              <label>
                Sınav stili (isteğe bağlı)
                <select
                  aria-label="Sınav stili"
                  disabled={busy}
                  value={examStyleId}
                  onChange={(e) => setExamStyleId(e.target.value)}
                >
                  <option value="">Genel soru üslubu</option>
                  {examStyles.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="product-note">Geçmiş sınav eklemek ve yeni sınav hazırlamak için soldaki <strong>Sınav</strong> menüsünü kullan.</p>
            </details>
            <p className="product-note">
              Sorular seçtiğin ders kaynaklarından hazırlanır. Yanıtından sonra
              açıklamayı ve ilgili kaynağı görebilirsin. Açık uçlu yanıtlar
              otomatik puanlanmaz.
            </p>
            </div>
          </form>
          <div className="section-heading mt-6">
            <h2>Önceki alıştırmalar</h2>
          </div>
          {history.length > 0 && (
            <p className="product-note" aria-live="polite">
              {summary.total} soru · {summary.answered} yanıtlandı · {summary.unanswered} yanıt bekliyor
            </p>
          )}
          {history.length > 0 && (
            <div role="group" aria-label="Alıştırma filtresi" className="flex gap-2 flex-wrap mb-3">
              {HISTORY_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={historyFilter === f.id}
                  className="source-badge"
                  onClick={() => setHistoryFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
          {history.length > 0 && visibleHistory.length === 0 && visibleSets.length === 0 && (
            <p className="product-note">Bu filtrede alıştırma yok.</p>
          )}
          {history.length > 0 && (
            <div className="quiz-clear">
              {confirming?.type === "bulk" ? (
                <div role="alertdialog" aria-label="Alıştırmaları silmeyi onayla" className="quiz-confirm">
                  <p>
                    {confirming.count} alıştırma silinecek. Bu alıştırmalara verdiğin yanıtlar Sonuçlarım'dan de kalkar; geri alınamaz.
                  </p>
                  <button type="button" className="quiz-danger" disabled={busy} onClick={() => removeFromHistory(() => api.deleteQuizzes(course, confirming.status))}>
                    Evet, sil
                  </button>
                  <button type="button" className="product-link" onClick={() => setConfirming(null)}>Vazgeç</button>
                </div>
              ) : (
                <details>
                  <summary>Listeyi temizle</summary>
                  <div className="quiz-clear-actions">
                    {summary.answered > 0 && (
                      <button type="button" className="product-link" disabled={busy} onClick={() => setConfirming({ type: "bulk", status: "answered", count: summary.answered })}>
                        Yanıtlananları sil ({summary.answered})
                      </button>
                    )}
                    {summary.unanswered > 0 && (
                      <button type="button" className="product-link" disabled={busy} onClick={() => setConfirming({ type: "bulk", status: "unanswered", count: summary.unanswered })}>
                        Yanıt bekleyenleri sil ({summary.unanswered})
                      </button>
                    )}
                    <button type="button" className="product-link" disabled={busy} onClick={() => setConfirming({ type: "bulk", status: "all", count: summary.total })}>
                      Hepsini sil ({summary.total})
                    </button>
                  </div>
                </details>
              )}
            </div>
          )}
          {visibleSets.map((s) => (
            <div key={s.id} className="resume-item" data-tone={s.total && s.answered === s.total ? "ok" : "wait"}>
              <button className="resume-row" disabled={busy} onClick={() => openSet(s.id)}>
                <strong>{s.name}</strong>
                <small>
                  {s.total} soru · {s.answered} yanıtlandı{s.status === "GENERATING" ? " · hazırlanıyor" : ""}
                </small>
              </button>
              <div className="resume-item-side">
                <button type="button" className="product-link" disabled={busy || s.status === "GENERATING"} aria-label={`${s.name}: yeniden başlat`} onClick={() => openSet(s.id, true)}>
                  Yeniden başlat
                </button>
                {confirming?.type === "set" && confirming.id === s.id ? (
                  <span role="alertdialog" aria-label="Seti silmeyi onayla" className="quiz-confirm">
                    <button type="button" className="quiz-danger" disabled={busy} onClick={() => removeFromHistory(() => api.deleteQuizSet(course, s.id))}>
                      Evet, sil
                    </button>
                    <button type="button" className="product-link" onClick={() => setConfirming(null)}>Vazgeç</button>
                  </span>
                ) : (
                  <button type="button" className="product-link quiz-delete" disabled={busy || s.status === "GENERATING"} aria-label={`${s.name} setini sil`} onClick={() => setConfirming({ type: "set", id: s.id })}>
                    Sil
                  </button>
                )}
              </div>
              {confirming?.type === "set" && confirming.id === s.id && (
                <p className="product-note">Setin soruları ve verdiğin yanıtlar Sonuçlarım'dan de kalkar.</p>
              )}
            </div>
          ))}
          {visibleHistory.map((q) => (
            <div key={q.id} className="resume-item" data-tone={statusTone(q)}>
              <button
                className="resume-row"
                disabled={busy}
                onClick={async () => {
                  const epoch = ++requestEpoch.current;
                  try {
                    const saved = await api.quiz(course, q.id);
                    if (epoch !== requestEpoch.current) return;
                    setQuizSet(null);
                    setQuiz(saved);
                    setResult(null);
                    setAnswer("");
                  } catch (e) {
                    if (epoch === requestEpoch.current) setError(videoErrorText(e));
                  }
                }}
              >
                <strong>{q.preview || q.topic}</strong>
                <small>
                  {q.topic} · {labels[q.kind]}
                </small>
              </button>
              <div className="resume-item-side">
                <span className="quiz-status" data-tone={statusTone(q)}>{historyLabel(q)}</span>
                {confirming?.type === "one" && confirming.id === q.id ? (
                  <span role="alertdialog" aria-label="Silmeyi onayla" className="quiz-confirm">
                    <button type="button" className="quiz-danger" disabled={busy} onClick={() => removeFromHistory(() => api.deleteQuiz(course, q.id))}>
                      Evet, sil
                    </button>
                    <button type="button" className="product-link" onClick={() => setConfirming(null)}>Vazgeç</button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="product-link quiz-delete"
                    disabled={busy}
                    aria-label={`${q.preview || q.topic} alıştırmasını sil`}
                    onClick={() => setConfirming({ type: "one", id: q.id })}
                  >
                    Sil
                  </button>
                )}
              </div>
              {confirming?.type === "one" && confirming.id === q.id && (
                <p className="product-note">Bu alıştırmaya verdiğin yanıtlar Sonuçlarım'dan de kalkar.</p>
              )}
            </div>
          ))}
        </aside>
        <section ref={questionPane}>
          {error && (
            <ErrorState
              title="Soru üretilemedi"
              actions={(
                <>
                  {!busy && course && !(watchedOnly && !topic.trim()) && (
                    <button type="button" className="product-link" onClick={() => start()}>Yeniden dene</button>
                  )}
                  {course && <button type="button" className="product-link" onClick={() => navigate(`/dersler/${course}/materyaller`)}>Materyallere git</button>}
                </>
              )}
            >
              {error}
            </ErrorState>
          )}
          {quizSet && (
            <div className="mb-5" aria-label="Alıştırma seti">
              {setRunning ? (
                <p role="status" className="product-note">
                  {quizSet.requested} sorudan {quizSet.produced} tanesi hazır; diğerleri hazırlanıyor…
                </p>
              ) : (
                <p className="product-note">
                  {quizSet.requested} sorudan {quizSet.produced} tanesi hazırlandı.{" "}
                  <button type="button" className="product-link" onClick={() => openSet(quizSet.id, true)}>Yeniden başlat</button>
                  {setIndex > 0 && (
                    <button type="button" className="product-link" onClick={() => openSetQuestion(setIndex - 1)}>← Önceki soru</button>
                  )}
                </p>
              )}
              {quizSet.note && <p className="product-note">{quizSet.note}</p>}
            </div>
          )}
          {sourceWarning && (
            <p className="quiz-source-warning mb-5" role="note">
              {sourceWarning}
            </p>
          )}
          {busy && !quiz ? <p role="status">Seçtiğin kaynaklardan soru hazırlanıyor ve denetleniyor…</p> : quizSet && !quiz ? (
            setRunning ? null : (
              <EmptyState title="Alıştırma seti boş kaldı">
                Bu konuda soru hazırlanamadı. Nedeni yukarıdaki notta yazıyor.
              </EmptyState>
            )
          ) : !quiz ? (
            <EmptyState title="Öğrendiklerini dene">
              Bir ders, konu ve soru türü seç. Gerçek kaynak bulunduğunda
              alıştırman burada açılır.
            </EmptyState>
          ) : (
            <article className="quiz-question product-panel">
              {quizSet && setQuestions.length > 0 && (
                <span className="source-badge">
                  Soru {setIndex + 1} / {setRunning ? quizSet.requested : setQuestions.length}
                </span>
              )}{" "}
              <span className="source-badge">{labels[quiz.kind]}</span>
              {quiz.question_style === "SOURCE_COMPLETION" && <p className="product-note">Kaynakta geçen kavramı hatırlama sorusu</p>}
              {quiz.objective && (
                <p className="product-note">Öğrenme hedefi: {quiz.objective}</p>
              )}
              {quiz.quality_state === "LEGACY_NOT_REVIEWED" && (
                <p className="product-note">
                  Bu eski alıştırma yeni kalite kontrolünden geçmemiştir.
                </p>
              )}
              <h2><RichInline text={joinWrappedLines(quiz.question)} /></h2>
              {quiz.note && <p className="product-note mb-5">{quiz.note}</p>}
              {quiz.topic_note && <p className="quiz-source-warning mb-5" role="note">{quiz.topic_note}</p>}
              <form
                className="product-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const epoch = ++requestEpoch.current;
                  setBusy(true);
                  try {
                    const result = await api.answerQuiz(course, quiz.id, answer);
                    if (epoch !== requestEpoch.current) return;
                    setResult({ ...result, picked: answer });
                    const history = await api.quizzes(course);
                    if (epoch === requestEpoch.current) setHistory(history);
                  } catch (err) {
                    if (epoch === requestEpoch.current) setError(videoErrorText(err));
                  } finally {
                    if (epoch === requestEpoch.current) setBusy(false);
                  }
                }}
              >
                {quiz.kind === "MATCHING" && quiz.prompts?.length ? (
                  <fieldset className="quiz-matching">
                    <legend className="sr-only">Her cümle için bir terim seç</legend>
                    {quiz.prompts.map((prompt, i) => {
                      const picked = matchingPicks(answer, quiz.prompts.length);
                      return (
                        <label key={i} className="quiz-matching-row">
                          <span><RichInline text={joinWrappedLines(prompt)} /></span>
                          <select
                            value={picked[i]}
                            aria-label={`${i + 1}. cümlenin terimi`}
                            onChange={(e) => {
                              const next = [...picked];
                              next[i] = e.target.value;
                              setAnswer(next.join(","));
                            }}
                          >
                            <option value="">Terim seç</option>
                            {quiz.options.map((option, k) => (
                              <option key={k} value={String(k)}>{option}</option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                  </fieldset>
                ) : quiz.options?.length ? (
                  <fieldset>
                    <legend className="sr-only">Yanıt seçenekleri</legend>
                    {quiz.options.map((option, i) => {
                      // After grading: the chosen option turns green or red; when it was wrong the answer key's
                      // option is outlined green (only when its text is exactly the key).
                      const graded = result && result.picked !== undefined && !result.matching && (result.score === 1 || result.score === 0);
                      const chosen = graded && result.picked === String(i);
                      const mark = chosen ? (result.score === 1 ? "correct" : "wrong") : graded && result.score === 0 && sameText(option, result.expected) ? "key" : "";
                      return (
                      <label
                        key={i}
                        className={`quiz-option ${answer === String(i) && !mark ? "selected" : ""} ${mark}`}
                      >
                        <input
                          type="radio"
                          name="quiz-answer"
                          value={i}
                          checked={answer === String(i)}
                          onChange={() => setAnswer(String(i))}
                        />
                        <span><RichInline text={option} /></span>
                        {mark && (
                          <strong className="quiz-option-mark">
                            {mark === "correct" ? "✓ Doğru" : mark === "wrong" ? "✗ Yanlış" : "✓ Doğru cevap"}
                          </strong>
                        )}
                      </label>
                      );
                    })}
                  </fieldset>
                ) : (
                  <label>
                    Yanıtın
                    <textarea
                      value={answer}
                      onChange={(e) => setAnswer(e.target.value)}
                      maxLength={2000}
                      rows={5}
                    />
                  </label>
                )}
                <Btn type="submit" disabled={busy || !answer.trim() || (quiz.kind === "MATCHING" && matchingPicks(answer, quiz.prompts?.length || 0).includes(""))}>
                  {busy ? "Yanıt kaydediliyor…" : "Yanıtı değerlendir"}
                </Btn>
              </form>
              {result && (
                <section
                  className="quiz-feedback"
                  aria-label="Alıştırma geri bildirimi"
                >
                  {(() => {
                    const verdict = verdictOf(result, quiz);
                    return verdict ? (
                      <p className="quiz-verdict" data-tone={verdict.tone} role="status">
                        <span aria-hidden="true">{verdict.mark}</span> {verdict.text}
                      </p>
                    ) : null;
                  })()}
                  <span className="source-badge">
                    {result.score === 1
                      ? "Cevap anahtarıyla eşleşti"
                      : result.score === 0
                        ? "Kaynağı tekrar incele"
                        : "Yanıtın kaydedildi"}
                  </span>
                  {result.suggestion ? (
                    <p>{result.suggestion.reason} <small>(Yapay zekâ yorumu, doğrulanmadı.)</small></p>
                  ) : (
                    <p>{result.message}</p>
                  )}
                  {result.objective && <p>Öğrenme hedefi: {result.objective}</p>}
                  {result.explanation && result.explanation !== result.quote && <RichText text={result.explanation} />}
                  {result.selected_option_feedback && (
                    <p>Seçtiğin yanıt: {result.selected_option_feedback}</p>
                  )}
                  {result.matching ? (
                    <>
                      <p><strong>Kaynaktaki eşleşmeler:</strong></p>
                      <blockquote>
                        {String(result.expected).split("\n").map((line, i) => (
                          <p key={i}>
                            <span aria-label={result.matching.correct_pairs[i] ? "doğru eşleştirdin" : "yanlış eşleştirdin"}>
                              {result.matching.correct_pairs[i] ? "✓" : "✗"}
                            </span>{" "}
                            {line}
                          </p>
                        ))}
                      </blockquote>
                    </>
                  ) : result.expected && (
                    <p>
                      <strong>Kaynakla eşleştirilen yanıt:</strong>{" "}
                      {result.expected}
                    </p>
                  )}
                  {result.source?.location && (
                    <p className="product-note">
                      Kaynak: {[result.source.title, locationLabel(result.source.location)].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {result.key_points?.length ? (
                    <KeyPoints key={result.id} points={result.key_points} />
                  ) : !result.matching && <blockquote>{result.quote}</blockquote>}
                  <div className="product-actions">
                    {quizSet && setIndex + 1 < setQuestions.length && (
                      <Btn onClick={() => openSetQuestion(setIndex + 1)}>
                        Sonraki soru →
                      </Btn>
                    )}
                    {quizSet && setIndex + 1 >= setQuestions.length && setRunning && (
                      <span className="product-note" role="status">Sonraki soru hazırlanıyor…</span>
                    )}
                    <Btn
                      onClick={() =>
                        navigate(`/dersler/${course}/calis`, {
                          openSource: result.source,
                        })
                      }
                    >
                      İlgili kaynağı aç →
                    </Btn>
                    <button
                      className="product-link"
                      onClick={() => {
                        setResult(null);
                        setAnswer("");
                      }}
                    >
                      Tekrar dene
                    </button>
                    <button
                      className="product-link"
                      onClick={() => navigate("/sonuclar")}
                    >
                      Çalışmalarımı incele
                    </button>
                  </div>
                </section>
              )}
            </article>
          )}
        </section>
      </div>
      )}
    </PageFrame>
  );
}
