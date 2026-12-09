# Arama ölçümü: d-cekimser (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `29a03ce` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, RERANK_ENABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.618 | 0.662 | 0.750 | 0.657 | 0.625 | 3713.0 | 7946.0 |
| kind: cross_lingual | 28 | 0.464 | 0.500 | 0.571 | 0.497 | — | 3906.9 | 7775.2 |
| kind: exact_term | 14 | 0.857 | 0.929 | 1.000 | 0.911 | — | 4410.1 | 7663.5 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 253.9 | 6991.2 |
| kind: paraphrase | 15 | 0.600 | 0.600 | 0.733 | 0.630 | — | 6687.1 | 8101.8 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.776 | — | 2707.1 | 2868.4 |
| dil: en->en | 25 | 0.696 | 0.739 | 0.870 | 0.748 | 0.500 | 5852.4 | 8058.8 |
| dil: tr->en | 37 | 0.516 | 0.548 | 0.613 | 0.546 | 0.667 | 3246.3 | 7775.2 |
| dil: tr->tr | 14 | 0.714 | 0.786 | 0.857 | 0.752 | — | 2327.0 | 2868.4 |
