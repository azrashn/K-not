import { useRef, useState } from "react";
import { api } from "../api/endpoints";
import { videoErrorText } from "../lib/video";

// Bir materyalden bilgi kartları. Arka yüzdeki alıntı kaynaktan birebirdir; kartlar saklanmaz.
export default function Flashcards({ courseId, materials, initial, onOpenSource }) {
  const usable = materials.filter((m) => m.status === undefined || m.status === "READY");
  const [picked, setPicked] = useState(initial || "");
  const material = usable.find((m) => m.id === picked) ?? usable[0];
  const [deck, setDeck] = useState({ status: "idle" });
  const [at, setAt] = useState(0);
  const [turned, setTurned] = useState(false);
  const latest = useRef(0);

  async function make() {
    const epoch = ++latest.current;
    setDeck({ status: "loading" });
    try {
      const result = await api.materialFlashcards(courseId, material.id);
      if (epoch !== latest.current) return;
      setAt(0);
      setTurned(false);
      setDeck({ status: "ready", items: result.items, materialId: material.id });
    } catch (e) {
      if (epoch === latest.current) setDeck({ status: "error", message: videoErrorText(e) });
    }
  }
  const go = (to) => {
    setAt(to);
    setTurned(false);
  };

  if (!material) return null;
  const shown = deck.status === "ready" && deck.materialId === material.id ? deck.items : null;
  const card = shown?.[at];
  return (
    <section className="flashcards product-panel" aria-labelledby="flashcards-h">
      <h2 id="flashcards-h" className="flashcards-title">Bilgi kartları</h2>
      <div className="flashcards-bar">
        <select aria-label="Kart materyali" value={material.id} onChange={(e) => setPicked(e.target.value)}>
          {usable.map((m) => (
            <option key={m.id} value={m.id}>{m.title}</option>
          ))}
        </select>
        <button type="button" className="action-btn" disabled={deck.status === "loading"} onClick={make}>
          Kart oluştur
        </button>
      </div>
      {deck.status === "loading" && <p role="status">Kartlar hazırlanıyor, bir dakika sürebilir…</p>}
      {deck.status === "error" && <p role="alert" className="product-error">{deck.message}</p>}
      {shown && !shown.length && <p role="status">Bu materyalden doğrulanabilir kart çıkarılamadı.</p>}
      {card && (
        <>
          <button type="button" className="flashcard" data-turned={turned} onClick={() => setTurned((v) => !v)}>
            <span className="flashcard-side">{turned ? "Cevap" : "Soru"}</span>
            <span key={`${at}-${turned}`} className="flashcard-text">{turned ? card.back || card.quote : card.front || card.term || card.text}</span>
            <span className="flashcard-hint">{turned ? "Soruya dön" : "Cevabı görmek için tıkla"}</span>
          </button>
          <div className="flashcards-bar">
            <button type="button" className="board-control" disabled={at === 0} onClick={() => go(at - 1)}>Önceki</button>
            <span>{at + 1} / {shown.length}</span>
            <button type="button" className="board-control" disabled={at === shown.length - 1} onClick={() => go(at + 1)}>Sonraki</button>
            {card.source && (
              <button type="button" className="product-link" onClick={() => onOpenSource(material, card.source.location)}>Kaynağa git</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
