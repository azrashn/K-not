# Faz K: hız ölçümü (9 Aralık 2026)

Ölçüm ortamı: Windows, Chrome headless, Lighthouse 12.8.2 (mobil = simüle yavaş 4G + 4x CPU, masaüstü = preset), `vite build` + `vite preview`, yalnızca herkese açık giriş sayfası. Oturum gerektiren sayfalar ve API süreleri ölçülemedi (Docker/MySQL kapalıydı; arama gecikmesini Faz C ölçüyor).

## Önce / sonra
| Ölçü | Önce | Sonra | Not |
|---|---|---|---|
| Masaüstü Lighthouse performans | 83 | 99 | FCP 1.8 → 0.7 s, LCP 1.8 → 0.8 s |
| Masaüstü ilk yükleme aktarımı | 545 KiB | 441 KiB | |
| Mobil Lighthouse performans | 84–86 | 83–85 | Aynı makinede ardışık A/B (3'er koşu): 84 / 84, FCP 3.5 s / 3.5 s. **Değişmedi.** |
| Üçüncü taraf istek (ilk açılış) | 5 (mobil), 7 (masaüstü) | 0 | Google Fonts kalktı |
| İlk boyamayı engelleyen dış CSS | 1 (≈950 ms) | 0 | |
| `StepBoard` parçası (KaTeX dahil) | 330 kB, çalışma alanı ile birlikte | 315 kB, tahta ilk gösterildiğinde | Lighthouse ile ölçülmedi (giriş gerekir); parça grafiğinden |
| Ana JS (`index-*.js`) | 373 kB (118 kB gzip) | aynı | |

## Yavaş olan ilk 5 şey
1. Google Fonts: ilk açılışta ≈264 kB, ek DNS/TLS ve ≈950 ms engelleme. **Düzeltildi** (yerel).
2. Ana JS 373 kB: mobil FCP/LCP ≈3.0–3.5 s'nin ana nedeni (react-dom + framer-motion). `LazyMotion` denendi: paket 291 kB'a indi ama mobil LCP 3.3 → 3.6 s oldu, **geri alındı**.
3. `StepBoard` (KaTeX) çalışma alanı açılırken yükleniyordu. **Düzeltildi** (tembel).
4. CSS 168 kB tek dosya, ilk boyamayı engelliyor (≈480 ms). Faz J+L CSS'i sadeleştireceği için dokunulmadı.
5. Caveat (≈105 kB) giriş sayfasında yükleniyor. Faz J'nin kararına bırakıldı.

Ölçülemeyenler: sohbet cevabı süresi, arama p50/p95, model ısınma süresi (servisler çalışmıyordu; boş ölçü uydurulmadı).

## Yerele alınan yazı tipleri
Geist (400–700, değişken), Newsreader (400–600 normal, 400–500 italik; optik boyut ekseni yok), JetBrains Mono (400–600), Courier Prime (700). Hepsi latin + latin-ext, `font-display: swap`, SIL OFL (lisanslar `src/assets/fonts/OFL-*.txt`). Caveat zaten yereldi. Tanım: `src/fonts.css`. Faz J bir aileyi bırakırsa ilgili `@font-face` blokları ve dosyalar silinir.
