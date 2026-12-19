import { useEffect, useRef, useState } from "react";

// "⋮ Diğer": cevabın altındaki ikincil eylemler. Klavye: Enter/Boşluk açar, ↑/↓ gezer, Esc kapatır.
export default function AnswerMoreMenu({ items, label = "Diğer", iconOnly = false, ariaLabel, down = false }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    root.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
    const away = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function onKeyDown(e) {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
      return;
    }
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const nodes = [...root.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
      const at = nodes.indexOf(document.activeElement);
      const next = e.key === "ArrowDown" ? (at + 1) % nodes.length : (at - 1 + nodes.length) % nodes.length;
      nodes[next]?.focus();
    }
  }

  return (
    <div className="answer-more" data-down={down || undefined} ref={root} onKeyDown={onKeyDown}>
      <button
        ref={trigger} type="button" className="answer-more-trigger"
        aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel} title={ariaLabel} onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden>⋮</span>{!iconOnly && ` ${label}`}
      </button>
      {open && (
        <div role="menu" aria-label={ariaLabel || "Diğer eylemler"} className="answer-more-list">
          {items.map((it) => (
            <button
              key={it.label} type="button" role="menuitem" disabled={it.disabled}
              onClick={() => { setOpen(false); trigger.current?.focus(); it.onSelect(); }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
