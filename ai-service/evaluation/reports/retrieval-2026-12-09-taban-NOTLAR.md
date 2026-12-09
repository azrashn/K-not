# Arama ölçümü: taban çizgisi (main `6d63171` + yalnızca ölçüm aracı)

Raporlar: `retrieval-2026-12-09-taban-unified.{json,md}` (sohbetin kullandığı hat) ve
`retrieval-2026-12-09-taban-rag.{json,md}` (`POST /courses/:id/answers` hattı, eski WBS hattı).
Veri: `evaluation/data/retrieval_labeled_v1.json`, 76 soru, elle etiketli. Yerel Chroma kopyası, e5-small.
Sonraki her arama değişikliği bu iki raporla `--compare` ile karşılaştırılır.

## Hangi hat nerede kullanılıyor

| Hat | Giriş | Koleksiyon | Kullanıldığı yer |
|---|---|---|---|
| `unified` | `knot_rag.unified.UnifiedIndex.search` (`POST /api/v1/knowledge/search`) | `knot_unified_<parmak izi>` | Sohbet / Kaynaklı soru (`knowledge.service.ts` → `/search`) |
| `rag` | `RetrievalService.retrieve` (RRF: yoğun + kelime) | `knot_chunks_v1` | `POST /courses/:id/answers` (`rag.service.ts`) |

Plan Faz D–F'yi `retrieval/service.py` üzerine kuruyor; sohbetin kullandığı sıralama ise `unified.py` içinde
(konu çapası + `rank_score` + `LOW_SCORE_RATIO` + kopya ayıklama zaten orada). Faz D+E+F başlamadan hangi hattın
değişeceğine karar verilmeli; ölçüm aracı ikisini de ölçer.

## unified, ana tablo (n = 76, k = 6)

| Grup | n | hit@1 | hit@3 | hit@k | MRR | no_answer yanlış pozitif |
|---|---|---|---|---|---|---|
| tümü | 76 | 0.559 | 0.647 | 0.706 | 0.613 | 0.625 |
| cross_lingual (tr→en) | 28 | 0.393 | 0.464 | 0.500 | 0.434 | — |
| exact_term | 14 | 0.786 | 0.929 | 0.929 | 0.857 | — |
| paraphrase | 15 | 0.533 | 0.600 | 0.733 | 0.597 | — |
| video | 11 | 0.727 | 0.818 | 0.909 | 0.780 | — |
| no_answer | 8 | — | — | — | — | 0.625 |

## rag, ana tablo (62 soru; 14 video sorusu atlandı, videolar `knot_chunks_v1` içinde yok)

| Grup | n | hit@1 | hit@3 | hit@k | MRR | no_answer yanlış pozitif |
|---|---|---|---|---|---|---|
| tümü | 62 | 0.463 | 0.630 | 0.704 | 0.556 | 1.000 |
| cross_lingual | 28 | 0.250 | 0.429 | 0.536 | 0.351 | — |
| exact_term | 14 | 0.857 | 0.929 | 0.929 | 0.893 | — |
| paraphrase | 12 | 0.500 | 0.750 | 0.833 | 0.642 | — |
| no_answer | 8 | — | — | — | — | 1.000 |

(`rag` hattında `RAG_MIN_SCORE` boş olduğu için hiçbir soruda "boş döndü" olmaz: no_answer yanlış pozitifi 1.0.
Bu bir ölçüm hatası değil, mevcut davranış; eşik yok.)

## Bu ölçümden çıkan gözlemler (düzeltme yapılmadı, yalnızca not)

1. **Türkçe soru + İngilizce slayt, `unified` hattında en zayıf grup**: hit@3 0.464. Yanıtlanabilir 7 soruda
   (cross_lingual) hiç kaynak dönmedi: `unified.search` her adayda soru ile metin arasında ortak bir "konu çapası"
   (kök eşleşmesi) arıyor, dil farklıysa yoğun benzerlik yüksek olsa bile aday eleniyor (`NO_TOPIC_ANCHOR`).
2. **İngilizce videonun bozuk transkripti gürültü üretiyor**: `ag_video` (ASR metni anlamsız) cross_lingual
   sorularının 6'sında ilk üçe giriyor. Kaynak kalitesi sorunu, sıralama kapısında filtrelenmiyor.
3. **no_answer**: `unified` 8 sorunun 5'inde bir şey döndürdü (yanlış pozitif 0.625). Dönenler konu çapasını
   rastgele paylaşan alakasız parçalar.
4. **Gecikme çok oynak**: aynı veri ve kodla `unified` p50 0.48 s, 0.93 s ve 2.5 s ölçüldü (ayni anda başka bir
   oturum makineyi yüklüyordu). Gecikme kıyası yalnızca makine boşken, aynı oturumda önce/sonra çalıştırılırsa anlamlı.
   Bu raporun gecikme sütunu bu yüzden kesin değer değil. Metrik sütunları deterministik (üç çalıştırmada aynı).
5. Etiket kalitesi: elle okunan sayfalar dışında kalıp aslında ilgili olabilecek komşu sayfalar var (özellikle
   animasyonlu, tekrarlı slaytlar). Bu "yanlış negatif" olabilir; tüm gruplar için aynı olduğundan fark
   ölçümlerini etkilemez ama mutlak sayıları biraz kötümser gösterir.

## Bilinen eksikler

- Gerçek bir PPTX dersi yerelde yok: PPTX/PDF soruları (`p14`, `p15`) K-NOT'un sentetik test düzeneğinden.
- Chapter_1/3/4 ve videolar var, ama git komutları ("git status") yerel indekste yok; exact_term soruları başka terimlerle.
- Videolar için etiketler ASR parçalarının sınırlarıdır; ASR gürültülü olduğundan etiket sınırları ±1 parça belirsizdir.
- Veri kümesi yalnızca bu makinedeki indeksle çalıştırılabilir (materyal başlıklarıyla çözülür, kimliklerle değil).
