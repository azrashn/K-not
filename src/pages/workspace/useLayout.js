import { useEffect, useRef, useState } from "react";

// Sütun yerleşimi: kaynak şeridi (1024–1279 px'te kendiliğinden daralır, kullanıcı seçimi hatırlanır),
// asistan sütununun sürüklenebilir genişliği ve <1024 px için üç bölmeli görünüm.
export const ASSISTANT_DEFAULT = 420, ASSISTANT_MIN = 340, ASSISTANT_MAX = 720;
const NARROW = "(max-width: 1279px)", COMPACT = "(max-width: 1023px)";

const readLS = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* yok say */ } };
const media = (q) => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(q) : null);

function useQuery(q) {
  const [on, setOn] = useState(() => !!media(q)?.matches);
  useEffect(() => {
    const m = media(q);
    if (!m) return undefined;
    const fn = () => setOn(m.matches);
    m.addEventListener?.("change", fn);
    return () => m.removeEventListener?.("change", fn);
  }, [q]);
  return on;
}

export function useLayout() {
  const asideRef = useRef(null);
  const narrow = useQuery(NARROW), compact = useQuery(COMPACT);
  // "0" / "1": öğrencinin açık seçimi; yoksa (null) genişliğe göre kendiliğinden karar verilir.
  const [railPref, setRailPref] = useState(() => {
    try { return localStorage.getItem("knot-ws-rail"); } catch { return null; }
  });
  const railOpen = compact || (railPref === null ? !narrow : railPref !== "0");
  function toggleRail() {
    const next = railOpen ? "0" : "1";
    try { localStorage.setItem("knot-ws-rail", next); } catch { /* yok say */ }
    setRailPref(next);
  }
  const [aw, setAw] = useState(() => { const v = readLS("knot-ws-aw"); return v > 0 ? v : null; });
  const clamp = (v) => Math.round(Math.min(ASSISTANT_MAX, Math.max(ASSISTANT_MIN, v)));
  function dragCols(e) {
    if (!asideRef.current) return;
    e.preventDefault();
    const w0 = asideRef.current.getBoundingClientRect().width, x0 = e.clientX;
    let latest = null;
    const move = (ev) => { latest = clamp(w0 - (ev.clientX - x0)); setAw(latest); };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest) writeLS("knot-ws-aw", latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  function keyCols(e) {
    const d = e.key === "ArrowLeft" ? 32 : e.key === "ArrowRight" ? -32 : 0;
    if (!d || !asideRef.current) return;
    e.preventDefault();
    const w = clamp(asideRef.current.getBoundingClientRect().width + d);
    setAw(w);
    writeLS("knot-ws-aw", w);
  }
  function resetSizes() {
    setAw(null);
    try { localStorage.removeItem("knot-ws-aw"); } catch { /* yok say */ }
  }
  // <1024 px: Kaynaklar | Oku | Sor
  const [pane, setPane] = useState("kaynaklar");
  return { asideRef, railOpen, toggleRail, aw, dragCols, keyCols, resetSizes, compact, pane, setPane };
}
