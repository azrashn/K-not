# S1c: ask() adım süreleri, ÖNCE (önbellek yok)

Tarih: 13 Aralık 2026. Dal: `fatih/s1-sayfa-onbellegi`.

## Nasıl ölçüldü
- Betik: `backend/scripts/measure-ask.ts` (`npx ts-node -T scripts/measure-ask.ts`).
- Aynı 10 soru, 20 tur = 200 `ask()` çağrısı. Bir ders, 6 PDF x 60 sayfa x ~3000 karakter.
- Sayfa kayıtları gerçek diskte (`LocalStorage`). Veritabanı ve AI servisi **bellekte yer tutucu**, gecikmesiz: Docker/MySQL bu makinede kapalı.
- Bu yüzden süreler yalnızca backend süreci içindeki işi gösterir. `model` ve `getir` içindeki AI çağrısı ile gerçek MySQL süresi **ölçülmedi**.
- Günlük satırı: `ask_timing {...}` (yalnız süre ve sayaç, içerik yok).

## Sonuç
| adım | p50 ms | p95 ms |
|---|---|---|
| materyal oku | 0.05 | 0.08 |
| getir | 0.02 | 0.03 |
| bağlam kur | 1.89 | 2.64 |
| model | 0.01 | 0.02 |
| doğrulama | 0.02 | 0.04 |
| kaydet | 0.04 | 0.08 |
| toplam | 2.03 | 2.83 |

Depo okuma / JSON ayrıştırma: 200 soruda 206 / 206. İlk sorudan sonraki 199 soruda 199 / 199 (her soruda 1).

Adım eşlemesi: "materyal oku" = `materials()` çağrıları; "bağlam kur" = kapsam, `segments()` (depo okuma + ayrıştırma + parçalama), görünüm penceresi, konuşma; "getir" = `/state`, `/index`, `/search`; "doğrulama" = kanıt ve izleme kapısı denetimi; "model" = `/explain`; "kaydet" = makbuz ve geçmişe yazma.
