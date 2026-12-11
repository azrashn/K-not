import { useRef, useState } from "react";

// Sütun genişlikleri ve kaynak şeridi: tarayıcıda hatırlanır.
export function useLayout() {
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

  return { centerRef, sideRef, askRef, railOpen, toggleRail, cols, askH, dragCols, keyCols, dragAsk, keyAsk, resetSizes };
}
