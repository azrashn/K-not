// Kaynak konumu etiketi. Metin görüntüden okunduysa (OCR) etiket bunu söyler; metin katmanından gelen
// ya da `text_source` olmayan konumlar eskisi gibi etiketlenir.
import { videoTime } from "./video";

export const OCR_NOTE = "Bu metin görüntüden okundu, küçük hatalar olabilir.";

export const fromImage = (location) => location?.text_source === "ocr";

const base = (l) =>
  l.kind === "video"
    ? `${videoTime(l.start_ms / 1000)}–${videoTime(l.end_ms / 1000)}`
    : l.kind === "page"
      ? `Sayfa ${l.page}`
      : l.kind === "slide"
        ? `Slayt ${l.slide}${l.section === "speaker_notes" ? " · konuşmacı notu" : ""}`
        : "Metin";

export const locationLabel = (l) => base(l) + (fromImage(l) ? " · OCR" : "");
