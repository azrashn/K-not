# Arama ölçümü: g-counter-b008 (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 46/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, VIDEO_TIME_BOOST=0.08, VIDEO_TIME_WEIGHT=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 46 | 0.500 | 0.643 | 0.691 | 0.580 | 0.750 | 410.1 | 3427.2 |
| kind: cross_lingual | 20 | 0.350 | 0.450 | 0.500 | 0.408 | — | 296.5 | 687.5 |
| kind: exact_term | 10 | 0.800 | 1.000 | 1.000 | 0.900 | — | 88.8 | 1426.0 |
| kind: no_answer | 4 | — | — | — | — | 0.750 | 95.3 | 604.4 |
| kind: paraphrase | 12 | 0.500 | 0.667 | 0.750 | 0.600 | — | 1942.5 | 5570.0 |
| dil: en->en | 18 | 0.647 | 0.765 | 0.824 | 0.718 | 0.000 | 1283.4 | 3755.9 |
| dil: tr->en | 25 | 0.409 | 0.500 | 0.545 | 0.462 | 1.000 | 214.9 | 687.5 |
| dil: tr->tr | 3 | 0.333 | 1.000 | 1.000 | 0.667 | — | 490.9 | 5570.0 |
