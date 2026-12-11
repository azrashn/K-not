import { ClipboardText } from "@phosphor-icons/react";
import LessonVideoControls from "../../components/LessonVideo";

// Araçlar sekmesi: ikincil işlemler karo ızgarası olarak (ad + tek satır açıklama).
// Her karo, eskiden başlıkta/okuyucuda duran düğmenin aynı işleyicisini çağırır.
function Tile({ title, hint, ...rest }) {
  return (
    <button type="button" className="tool-tile" {...rest}>
      <strong>{title}</strong>
      <span>{hint}</span>
    </button>
  );
}

export default function ToolsGrid({
  courseId, navigate, selected, question, turns, shownPage, openChapterPage, boardable, boardPending, onBoard,
  selfCheckOpen, onSelfCheck, selfCheckButton,
}) {
  const page = selected && shownPage ? [{ material_id: selected.id, page: shownPage }] : [];
  return (
    <div className="tool-tiles">
      <Tile
        title="Alıştırma yap"
        hint="Bu konudan sorular çöz"
        onClick={() =>
          navigate(`/dersler/${courseId}/alistirma`, {
            topic: question || turns.at(-1)?.question,
            ...(selected ? { materialId: selected.id, materialTitle: selected.title } : {}),
          })
        }
      />
      <Tile title="Kapsam haritası" hint="Hangi konular işlendi" onClick={() => navigate(`/dersler/${courseId}/ilerleme`)} />
      <button
        type="button"
        className="tool-tile self-check-open"
        aria-expanded={selfCheckOpen}
        aria-controls="self-check-panel"
        ref={selfCheckButton}
        onClick={onSelfCheck}
      >
        <strong><ClipboardText size={14} weight="bold" aria-hidden="true" /> Beni kontrol et</strong>
        <span>Kendi cümlelerini kaynakla karşılaştır</span>
      </button>
      <Tile
        title="Tahtada anlat"
        hint={boardPending ? "Tahta hazırlanıyor…" : boardable ? "Son cevabı adım adım göster" : "Önce bir soru sor"}
        disabled={boardPending || !boardable}
        onClick={onBoard}
      />
      <LessonVideoControls
        tile
        courseId={courseId}
        pages={page}
        onOpenPage={openChapterPage}
      />
    </div>
  );
}
