# Arama ölçümü: g-counter-b015 (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 46/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, VIDEO_TIME_BOOST=0.15, VIDEO_TIME_WEIGHT=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 46 | 0.500 | 0.643 | 0.691 | 0.580 | 0.750 | 614.2 | 4238.8 |
| kind: cross_lingual | 20 | 0.350 | 0.450 | 0.500 | 0.408 | — | 669.3 | 3192.2 |
| kind: exact_term | 10 | 0.800 | 1.000 | 1.000 | 0.900 | — | 612.8 | 4238.8 |
| kind: no_answer | 4 | — | — | — | — | 0.750 | 99.3 | 590.8 |
| kind: paraphrase | 12 | 0.500 | 0.667 | 0.750 | 0.600 | — | 1531.8 | 5893.3 |
| dil: en->en | 18 | 0.647 | 0.765 | 0.824 | 0.718 | 0.000 | 1784.8 | 5893.3 |
| dil: tr->en | 25 | 0.409 | 0.500 | 0.545 | 0.462 | 1.000 | 566.5 | 3192.2 |
| dil: tr->tr | 3 | 0.333 | 1.000 | 1.000 | 0.667 | — | 264.7 | 464.7 |
