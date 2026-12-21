import { useRef, useState } from "react";
import { api } from "../api/endpoints";
import { videoErrorText } from "../lib/video";
import Choices from "./Choices";

// Seçilen materyallerden bilgi kartları. Arka yüzdeki alıntı kaynaktan birebirdir; kartlar saklanmaz.
export default function Flashcards({ courseId, materials, initial, onOpenSource }) {
  const usable = materials.filter((m) => m.status === undefined || m.status === "READY");
  const [picked, setPicked] = useState(initial ? [initial] : null); // null: henüz dokunulmadı, ilk materyal
  const chosen = picked === null ? usable.slice(0, 1) : usable.filter((m) => picked.includes(m.id));
  const [deck, setDeck] = useState({ status: "idle" });
  const [at, setAt] = useState(0);
  const [turned, setTurned] = useState(false);
  const latest = useRef(0);

  // Materyaller sırayla işlenir; biri kart vermezse ötekiler yine gösterilir.
  async function make() {
    const epoch = ++latest.current;
    const items = [];
    const failed = [];
    for (const [i, material] of chosen.entries()) {
      setDeck({ status: "loading", step: `${i + 1}/${chosen.length}` });
      try {
        const result = await api.materialFlashcards(courseId, material.id);
        items.push(...result.items.map((item) => ({ ...item, material })));
      } catch (e) {
        failed.push(`${material.title}: ${videoErrorText(e)}`);
      }
      if (epoch !== latest.current) return;
    }
    setAt(0);
    setTurned(false);
    setDeck({ status: "ready", items, failed });
  }
  const go = (to) => {
    setAt(to);
    setTurned(false);
  };

  if (!usable.length) return null;
  const shown = deck.status === "ready" ? deck.items : null;
  const card = shown?.[at];
  return (
    <section className="flashcards product-panel" aria-labelledby="flashcards-h">
      <h2 id="flashcards-h" className="flashcards-title">Bilgi kartları</h2>
      <div className="flashcards-pick">
        <Choices label="Kart materyalleri (birden fazla seçebilirsin)" multiple value={chosen.map((m) => m.id)} onChange={setPicked} options={usable.map((m) => [m.id, m.title])} />
        <button type="button" className="action-btn" disabled={deck.status === "loading" || !chosen.length} onClick={make}>
          Kart oluştur
        </button>
      </div>
      {deck.status === "loading" && <p role="status">Kartlar hazırlanıyor ({deck.step}), materyal başına bir dakika sürebilir…</p>}
      {deck.status === "ready" && deck.failed.map((f) => <p key={f} role="alert" className="product-error">{f}</p>)}
      {shown && !shown.length && !deck.failed.length && <p role="status">Doğrulanabilir kart çıkarılamadı.</p>}
      {card && (
        <>
          <button type="button" className="flashcard" data-turned={turned} onClick={() => setTurned((v) => !v)}>
            <span className="flashcard-side">{turned ? "Cevap" : "Soru"} · {card.material.title}</span>
            <span key={`${at}-${turned}`} className="flashcard-text">{turned ? card.back || card.quote : card.front || card.term || card.text}</span>
            <span className="flashcard-hint">{turned ? "Soruya dön" : "Cevabı görmek için tıkla"}</span>
          </button>
          <div className="flashcards-bar">
            <button type="button" className="board-control" disabled={at === 0} onClick={() => go(at - 1)}>Önceki</button>
            <span>{at + 1} / {shown.length}</span>
            <button type="button" className="board-control" disabled={at === shown.length - 1} onClick={() => go(at + 1)}>Sonraki</button>
            {card.source && (
              <button type="button" className="product-link" onClick={() => onOpenSource(card.material, card.source.location)}>Kaynağa git</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
