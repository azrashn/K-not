| Video | Sayfa | Beat | Düşen | Süre (sn) | Üretim (sn) | Cihaz |
|---|---|---|---|---|---|---|
| Chapter 3 · UDP | 30 | 5 | 2 | 35.8 | 29.9 | GPU (Ollama) + CPU (Piper) |
| Chapter 3 · TCP | 60,61 | 3 | 4 | 21.0 | 21.4 | GPU (Ollama) + CPU (Piper) |
| Hashing | 6 | 2 | 5 | 15.7 | 19.9 | GPU (Ollama) + CPU (Piper) |
| Integral notları | 2 | 2 | 1 | 22.7 | 19.6 | GPU (Ollama) + CPU (Piper) |
| Degisken degistirme (PPTX) | 2 | 3 | 4 | 18.4 | 7.7 | GPU (Ollama) + CPU (Piper) |


El ile kontrol (kareler, her beat'in vurgulanan satırına bakılarak; 2026-12-09, yerel Ollama modeli + Piper, GPU/CPU):

| Video | Vurgulu beat | Satır doğru | Not |
|---|---|---|---|
| Chapter 3 · UDP s.30 | 4 (1 beat'te satır yok) | 3 doğru, 1 gevşek | 4. beat ("HTTP/3 UDP üzerinde çalışır") "if reliable transfer … (e.g., HTTP/3)" satırını vurguluyor; "HTTP/3" maddesi daha doğru olurdu |
| Chapter 3 · TCP s.60-61 | 3 | 3/3 | Ders sayfası rdt2.2: model "TCP" dediği cümleleri kapı düşürdü |
| Hashing s.6 | 2 | 2/2 | |
| Integral notları s.2 | 2 | (kareler bakılmadı; bench anahtar çakışması nedeniyle artifact PPTX ile aynı dizine düştü) | yalnızca başlık satırlarını okuyor |
| Değişken değiştirme PPTX s.2 | 2 (1 beat'te satır yok) | 2/2 | "x değişkeni, işlemde kullanılır" sayfada olmayan bir dolgu cümlesi (PARTIAL olarak geçti) |

Bilinen eksikler: ASCII-Türkçe kaynak (diyakritiksiz) üzerinde Türkçe anlatım "DIFFERENT_LANGUAGE" ile düşüyor; çapraz dilde yalnızca çeviriyle doğrulanabilen beat'ler kaybolabiliyor; 4B model bazen bir satır erken işaret ediyor (yeniden hedefleme bunu çoğunlukla düzeltiyor).
