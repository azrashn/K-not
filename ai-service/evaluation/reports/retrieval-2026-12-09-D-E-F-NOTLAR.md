# Faz D+E+F ölçümü (unified hattı, 76 soru, taban = `retrieval-2026-12-09-taban2`)

Aynı veri, aynı indeks kopyası, aynı kod; yalnızca bayraklar farklı. Her satırın JSON/MD raporu bu klasörde.
`taban2` bayrak kapalıyken yeniden çalıştırılan taban: ilk taban raporuyla metrikleri birebir aynı (deterministik).

| Konfig | cross_lingual h@1/h@3 | exact_term h@1/h@3 | paraphrase h@1/h@3 | video h@1/h@3 | no_answer yanlış poz. | hit@1 | hit@3 | MRR | p50 ms | p95 ms | modlar |
|---|---|---|---|---|---|---|---|---|---|---|---|
| taban | 0.39/0.46 | 0.79/0.93 | 0.53/0.60 | 0.73/0.82 | 0.625 | 0.559 | 0.647 | 0.613 | 269 | 1806 | — |
| +D (çekimsersiz, `RERANK_ABSTAIN_BELOW=0`) | 0.43/0.46 | 0.86/0.93 | 0.60/0.60 | **0.64**/0.82 | 0.625 | 0.588 | 0.647 | 0.637 | 3592 | 7857 | reranked 63 |
| **+D (çekimser 0.05)** | 0.46/0.50 | 0.86/0.93 | 0.60/0.60 | 0.73/0.82 | 0.625 | **0.618** | **0.662** | **0.657** | 3713 | 7946 | abstained 15, reranked 48 |
| +D (`RERANK_CROSS_LINGUAL=false`) | 0.39/0.46 | 0.86/0.93 | 0.60/0.60 | 0.73/0.82 | 0.625 | 0.588 | 0.647 | 0.631 | 560 | 7983 | skipped 22, abstained 9, reranked 32 |
| +F (`DEDUPE_THRESHOLD=0.9`) | 0.39/0.46 | 0.79/0.93 | 0.53/0.60 | 0.73/0.82 | 0.625 | 0.559 | 0.647 | 0.613 | 270 | 1849 | — |
| +D(çekimser)+E+F | 0.46/0.50 | 0.86/0.93 | 0.60/0.60 | 0.73/0.82 | 0.625 | 0.618 | 0.662 | 0.657 | 3677 | 8097 | abstained 15, reranked 48 |
| E, rag hattı (`EVIDENCE_LAYERS=on`) | rapor: `…-e-katman` | | | | | | | | | | karşılaştırma taban-rag ile |

Model: `BAAI/bge-reranker-v2-m3` (Apache-2.0, 2.19 GB, ~568M parametre), RERANK_CANDIDATES=20. **Torch bu sanal ortamda
yalnızca CPU sürümü (2.14.1+cpu): yeniden sıralayıcı CPU'da çalıştı, VRAM ölçülemedi.** Gecikme sütunu bu yüzden CPU'ya aittir;
makine yük altındayken değişir.

## Okuma
- **Çekimser kural işe yarıyor.** Çekimsersiz yeniden sıralama videoda hit@1'i 0.73 → 0.64'e düşürüyor (Türkçe ASR
  transkriptinde sıra gürültü). Çekimser (0.05) bunu geri alıyor (0.73) ve genel olarak en iyi satır: hit@1 +0.059,
  hit@3 +0.015, MRR +0.044. 63 sorunun 15'inde çekimser kaldı.
- **Kabul ölçütleri (plan §10):** cross_lingual hit@3 kötüleşmedi (0.46 → 0.50) ✔; exact_term korundu ✔;
  no_answer yanlış pozitifi artmadı (0.625) ✔; p95 raporda ✔. **paraphrase hit@3 artmadı (0.60 → 0.60) ✗**: yalnızca
  hit@1 arttı (0.53 → 0.60). Video eşleme (links.py) bu dalda **yapılmadı** (aşağıda).
- **Bedeli büyük:** p50 0.27 s → 3.7 s, p95 1.8 s → 7.9 s (CPU). Kazanç küçük, 76 soruda tek tek 1–3 soru. Bu yüzden
  varsayılan KAPALI; GPU'lu torch kurulursa ya da aday sayısı düşürülürse (RERANK_CANDIDATES=10) yeniden ölçülmeli.
- **`RERANK_CROSS_LINGUAL=false`** gecikmeyi p50'de 0.56 s'ye indiriyor ama kazancı da götürüyor (cross_lingual h@1 0.39).
- **F (yakın kopya) ve E (kanıt katmanı) bu veride hiçbir şeyi değiştirmedi.** F: ilk 6 sonuçta Jaccard ≥ 0.9 kopya yok
  (unified zaten tam kopya ve çakışan video parçalarını eliyor). E: yerel indekste tüm belgelerin türü aynı (`notes`),
  karışık tür yok, ölçülecek bir şey çıkmadı; `unified` indeksinde `document_type` alanı da yok.
- Bu ölçüm cross_lingual'daki asıl sorunu çözmüyor: yeniden sıralayıcı yalnızca elenmemiş adayları sıralar. `unified.py`
  `NO_TOPIC_ANCHOR` ile Türkçe soruda İngilizce slaytı aday olmadan eliyor (7 yanıtlanabilir soru boş döndü). Daha büyük kaldıraç orada.

## Öneri (varsayılanlar)
| Bayrak | Varsayılan | Gerekçe |
|---|---|---|
| `RERANK_ENABLED` | **kapalı** | En iyi konfig (çekimser) hit@1 +0.06, ama p50 14× yavaş (CPU). GPU'da yeniden ölçmeden açma |
| `RERANK_ABSTAIN_BELOW` | 0.05 | 0 iken videoda geriliyor; 0.05'te gerileme yok |
| `RERANK_CROSS_LINGUAL` | true | false kazancı götürüyor |
| `RERANK_CANDIDATES` | 20 | plan değeri; 10 ölçülmedi |
| `DEDUPE_THRESHOLD` | 0 (kapalı) | Kanıtlanmış kazanç yok; açmak zararsız (IPv4/IPv6 testi var) |
| `EVIDENCE_LAYERS` | kapalı | Yerel veride tek tür; ölçülemedi. Past exam hâlâ aramada kanıt olarak çıkıyor |

## Yapılmayanlar / bilinen eksikler
- Daha küçük çok dilli ikinci aday ölçülmedi (yalnızca bge-reranker-v2-m3).
- VRAM ölçülmedi (torch CPU).
- Faz D madde 7 (`links.py` video ↔ slayt eşleme eşiğini yeniden sıralayıcıyla yeniden ayarlama, `docs/video-slayt-esleme-esik.md`) yapılmadı.
- E: arayüzde kaynak rozetinde tür gösterimi yapılmadı; unified indeksine `document_type` taşınmadı (backend değişikliği gerekir).
- F, `RetrievalService` hattına eklenmedi (yalnızca unified).
- `rag` hattına yeniden sıralama eklenmedi.

## GPU'da yeniden ölçüm (RTX 5060 Laptop, 8 GB; torch 2.11.0+cu128; ayrı sanal ortam, uygulamanın `.venv`'ine dokunulmadı)
Raporlar: `retrieval-2026-12-09-gpu-*`. Sıralama kalitesi CPU'dakiyle aynı; fark gecikme ve bellekte.

| Konfig (GPU) | cross_lingual h@1/h@3 | exact_term h@1/h@3 | paraphrase h@1/h@3 | video h@1/h@3 | no_answer yanlış poz. | hit@1 | hit@3 | MRR | p50 ms | p95 ms | GPU tepe MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| taban (e5 GPU'da) | 0.39/0.46 | 0.79/0.93 | 0.53/0.60 | 0.73/0.82 | 0.625 | 0.559 | 0.647 | 0.613 | 189 | 1711 | 458 |
| **+D çekimser, 20 aday** | 0.46/0.50 | 0.86/0.93 | 0.60/0.60 | 0.73/0.82 | 0.625 | **0.618** | **0.662** | **0.657** | 451 | 2353 | 2887 |
| +D çekimser, 10 aday | 0.46/0.50 | 0.79/0.93 | 0.60/0.60 | 0.73/0.82 | 0.625 | 0.603 | 0.662 | 0.645 | 346 | 1989 | 2787 |

- GPU'da yeniden sıralamanın bedeli p50 +0.26 s, p95 +0.64 s; tepe GPU belleği ~2.9 GB (e5 ile birlikte, 8 GB'a rahat sığar; Ollama ve Piper ile birlikte ölçülmedi).
- 10 aday exact_term'i geri düşürüyor (0.86 → 0.79), kazancı küçültüyor: 20 kalsın.
- Güncel öneri: GPU'lu makinede `RERANK_ENABLED=true` (çekimser, 20 aday) açılabilir. Kod varsayılanı yine KAPALI, çünkü CPU'lu bir makinede
  p50 ~3.7 s olur. Açmadan önce Ollama ile birlikte VRAM kontrolü yapılmalı. Kazanç yine küçük (hit@1 +0.06); paraphrase hit@3 artmadı.
