# Faz G ölçümü: video izleme anına göre zaman ağırlığı (unified hattı)

Veri: `retrieval_labeled_v1.json` (76 soru) + `retrieval_watching_v1.json` (yeni; video anı bilgisi). Aynı indeks kopyası,
yeniden sıralama KAPALI. Her sorunun aranması `active_material_id` + `current_time_ms` ile yapılır (öğrenci o videoyu izliyormuş gibi).
**"Önce" = bugünkü davranış** (bayrak kapalı: açık videonun her parçasına düz +0.4 `ACTIVE_MATERIAL_BOOST`), "sonra" = `VIDEO_TIME_WEIGHT=true`.

Kümeler: `after` (11 video sorusu, cevap aralığı bitiminden 20 sn sonra), `far` (aynı 11 soru, 600 sn sonra: öğrenci uzaktaki konuyu soruyor),
`counter` (46 soru: cevabı PDF/TXT/PPTX'te olan ya da cevabı olmayan sorular, ders videosu ortasında oynarken sorulur).

| Konfig (BOOST) | after h@1 / h@3 / MRR | far h@1 / h@3 / MRR | counter h@1 / h@3 / h@k / no_answer yanlış poz. |
|---|---|---|---|
| kapalı (bugün) | 0.727 / 0.818 / 0.818 | 0.727 / 0.818 / 0.796 | 0.476 / 0.619 / 0.667 / 0.75 |
| açık, BOOST=0 (yalnızca düz +0.4 kalkar) | 0.727 / 0.818 / 0.803 | 0.727 / 0.818 / 0.780 | 0.500 / 0.643 / 0.690 / 0.75 |
| açık, 0.02 / 0.03 | 0.727 / 1.000 / 0.818 | 0.545 / 0.818 / 0.674 | — |
| açık, 0.05 | 0.727 / 1.000 / 0.818 | 0.545 / 0.818 / 0.674 | 0.500 / 0.643 / 0.690 / 0.75 |
| açık, 0.08 / 0.12 / 0.15 | 0.727 / 1.000 / 0.818 | 0.545 / 0.727 / 0.667 | 0.500 / 0.643 / 0.690 / 0.75 |

## Okuma (dürüst)
- **Video sorularında hit@1 artmadı** (0.727 → 0.727); plan §10'un G ölçütü karşılanmadı. hit@3 0.82 → 1.00 (v06, v07: 4. sıradan 3. sıraya), ama bu 11 soruda 2 soru.
- **Bedeli de var:** öğrenci uzaktaki bir konuyu sorarsa (`far`) hit@1 0.73 → 0.55 (v03: 1→2, v11: 1→3/4). Küçük bir bonus (0.02) bile aynı kaybı veriyor; bonusun büyüklüğü değil, yakın parçanın öne geçmesi yeterli.
- **Karşı vakalar:** cevabı PDF'te olan 42 sorunun hiçbirinde PDF kaynağı kaybolmadı; tersine hit@k 0.667 → 0.690 (x04: boş döndü → 2. sırada geldi), çünkü videoya düz +0.4 verilmesi artık yok. Bu kazanç zaman bonusundan değil, düz payın video için kalkmasından geliyor (BOOST=0 satırı aynı sayıları verir). no_answer yanlış pozitifi artmadı (0.75).
- Örneklem küçük (11 video sorusu); farklar 1–2 sorudan ibaret. Kesin kazanç iddiası yok.

## Öneri
| Ayar | Değer | Gerekçe |
|---|---|---|
| `VIDEO_TIME_WEIGHT` | **kapalı** | hit@1 artmadı, `far` kümesinde geriledi. Açmak için daha fazla video sorusuyla yeniden ölçülmeli |
| `VIDEO_TIME_BOOST` | 0.12 | plan aralığı 0.10–0.15; ölçümde 0.05–0.15 arası fark yok |
| `VIDEO_TIME_BEHIND_S` / `AHEAD_S` / `DECAY_S` | 180 / 20 / 120 | plan değerleri |
| `VIDEO_TIME_EXTRA_CANDIDATES` | 5 | plan değeri |
| `VIDEO_MOMENT_RADIUS_S` | 60 | "Bu anı açıkla" kapsamı (`moment_only`) |
Not: ayrı bir iyileştirme adayı: açık videonun düz +0.4 payı (`ACTIVE_MATERIAL_BOOST`) karşı vakalarda PDF'i geri itiyor; bayrak kapalıyken dokunulmadı.
