import LessonVideoControls, { MyVideos } from "../../components/LessonVideo";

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
  courseId, navigate, selected, question, turns, shownPage, openChapterPage, boardable, boardPending, onBoard, onQuick, quickReady,
}) {
  const page = selected && shownPage ? [{ material_id: selected.id, page: shownPage }] : [];
  return (
    <div className="tool-tiles">
      <Tile
        title="Kısaca anlat"
        hint={quickReady ? "Açık kaynağı yeni sohbette kısaca anlat" : "Önce bir kaynak aç"}
        disabled={!quickReady}
        onClick={onQuick}
      />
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
      <Tile title="Bilgi kartları" hint="Kaynaktan soru-cevap kartı üret" onClick={() => navigate(`/dersler/${courseId}/alistirma`, { flashcards: selected?.id })} />
      <Tile title="Kapsam haritası" hint="Hangi konular işlendi" onClick={() => navigate(`/dersler/${courseId}/ilerleme`)} />
      <Tile title="Kendin Anlat" hint="Kendi cümlelerini kaynakla karşılaştır" onClick={() => navigate(`/dersler/${courseId}/kontrol`)} />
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
      <MyVideos courseId={courseId} onOpenPage={openChapterPage} />
    </div>
  );
}
