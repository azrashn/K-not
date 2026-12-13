# S1c: ask() adım süreleri, SONRA (S1a + S1b)

Tarih: 13 Aralık 2026. Yöntem, veri ve sınırlar [s1-once.md](s1-once.md) ile aynı: aynı 10 soru, 20 tur = 200 çağrı, 6 PDF x 60 sayfa, gerçek disk, veritabanı ve AI servisi gecikmesiz yer tutucu.

## Önce / sonra (ms)
| adım | önce p50 | önce p95 | sonra p50 | sonra p95 |
|---|---|---|---|---|
| materyal oku | 0.05 | 0.08 | 0.04 | 0.07 |
| getir | 0.02 | 0.03 | 0.00 | 0.02 |
| bağlam kur | 1.89 | 2.64 | 0.02 | 0.04 |
| model | 0.01 | 0.02 | 0.00 | 0.01 |
| doğrulama | 0.02 | 0.04 | 0.01 | 0.03 |
| kaydet | 0.04 | 0.08 | 0.02 | 0.06 |
| toplam | 2.03 | 2.83 | 0.10 | 0.21 |

"Sonra" üç ardışık koşunun ortası (toplam p50 0.10 / 0.11 / 0.10, p95 0.20 / 0.26 / 0.21).

## Depo okuma ve JSON ayrıştırma (200 soru)
| | önce | sonra |
|---|---|---|
| depo okuma | 206 | 6 |
| JSON ayrıştırma | 206 | 6 |
| ilk sorudan sonraki 199 soruda okuma / ayrıştırma | 199 / 199 | 0 / 0 |

Kalan 6 okuma, ilk soruda dersin 6 PDF'inin indekslenmesi (soğuk başlangıç) içindir.

## Sınırlar
- S1b (materyal listesi) kazancı burada görünmez: veritabanı yer tutucusu gecikmesiz. `ask()` kendi 3 `materials()` çağrısında bilerek taze okur (önbellek kullanmaz); S1b liste, önizleme, kaynak, bul, bağlantılar, öz-kontrol ve quiz kaynak uçlarına yarar. Gerçek MySQL ile ölçülmedi.
- Gerçek MySQL ve AI servisi süreleri ölçülemedi (Docker kapalı).

## Gerçek MySQL ölçümü
`backend/test/api/measure-s1.spec.ts` CI'da `test:api` içinde çalışır ve tabloyu iş günlüğüne yazar (materyal listesi: taze okuma / önbellekten; `ask()` adımları). AI servisi yer tutucudur. Yerelde çalıştırılmadı (MySQL yok); sonuçlar buraya CI günlüğünden aktarılmadıkça bu belgede sayı yoktur.
