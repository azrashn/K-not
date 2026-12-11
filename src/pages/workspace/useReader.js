import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api/endpoints";
import { useVideoProgress } from "../../hooks/useVideoProgress";
import { videoErrorText } from "../../lib/video";
import { chapterLocation } from "../../lib/lesson-video";
import { rememberMaterial } from "../../lib/last-material";

// Okuyucu: açık materyal, sayfa/video konumu, kaynak parçaları ve bağlantılarla gezinme.
export function useReader({ courseId, materials, refresh, setError, selected, setSelected, scopeMode, setReferences, takeIntent, player, pending, previewRequest }) {
  const [segments, setSegments] = useState([]),
    [source, setSource] = useState(null);
  const [url, setUrl] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewport, setViewport] = useState(null),
    [currentMs, setCurrentMs] = useState(0);
  const intent = useRef(null),
    intentConsumed = useRef(false);
  const initialSeek = useRef(false);
  const viewerTop = useRef(null);
  const [tab, setTab] = useState("sayfa");
  // Opening a page/video from a similar-explanation link changes only what is shown. The
  // conversation, references and scope stay as they are; the student is told and can go back.
  const [linkNotice, setLinkNotice] = useState(null);
  const viewportChanged = useCallback((v) => setViewport(v), []);
  useEffect(() => {
    setLinkNotice((n) => (n && n.openedId === selected?.id ? n : null));
  }, [selected?.id]);
  useEffect(() => {
    setTab("sayfa");
  }, [selected?.id]);
  const videoId = selected?.kind === "VIDEO" ? selected.source_id : null;
  const watch = useVideoProgress(courseId, videoId, Boolean(videoId), player);
  useEffect(() => {
    if (!intentConsumed.current) {
      intent.current = takeIntent?.();
      intentConsumed.current = true;
    }
  }, [takeIntent]);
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
  return {
    segments, setSegments, source, setSource, url, confirmDelete, setConfirmDelete, viewport, setViewport, currentMs, setCurrentMs,
    initialSeek, viewerTop, tab, setTab, linkNotice, setLinkNotice, videoId, watch, viewportChanged, select, openEvidence, readTime,
    openLink, openChapterPage, hasReadyVideo, hasReadyDocument, shownPage, chooseSegment,
  };
}
