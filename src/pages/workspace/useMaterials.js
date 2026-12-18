import { useCallback, useEffect, useState } from "react";
import { api } from "../../api/endpoints";
import { useShellCourse } from "../../app/shell-context";
import { videoErrorText } from "../../lib/video";
import { uploadProblem } from "../../lib/upload-check";

// Ders ve materyal listesi: yükleme, bağlantı ekleme, işleme durumunun yenilenmesi.
export function useMaterials({ courseId, limits, setError, setSelected, activeRequest, previewRequest }) {
  // Ders kabuğunda ders verisi kabuktan gelir; burada yalnız materyal listesi istenir.
  const shell = useShellCourse();
  const inShell = Boolean(shell);
  const [ownCourse, setCourse] = useState(null),
    [materials, setMaterials] = useState([]);
  const course = inShell ? (shell.data?.id === courseId ? shell.data : null) : ownCourse;
  const [uploading, setUploading] = useState(false);
  // Ders yoksa ya da öğrenci üye değilse çalışma alanı hiç çizilmez (soru kutusu, yükleme yok).
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploadMode, setUploadMode] = useState("document"),
    [link, setLink] = useState(""),
    [linkBusy, setLinkBusy] = useState(false);
  // Sekme başlığı dersin adını söyler (App yalnız sayfa türünü bilir).
  // Kabukta başlığı kabuk yazar ("Çalış · Ders").
  useEffect(() => {
    if (!inShell && course?.name) document.title = `${course.name} — K-not`;
  }, [inShell, course?.name]);
  const refresh = useCallback(
    async (signal) => {
      const [c, m] = await Promise.all([
        inShell ? null : api.course(courseId, signal),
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
    [courseId, inShell],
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
    if (
      !materials.some(
        (m) => !["READY", "FAILED", "failed", "UNAVAILABLE"].includes(m.status),
      )
    )
      return;
    const timer = setInterval(() => refresh().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [materials, refresh]);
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
  return { course, materials, uploading, setUploading, missing, loading, uploadMode, setUploadMode, link, setLink, linkBusy, refresh, upload, uploadMany, importLink };
}
