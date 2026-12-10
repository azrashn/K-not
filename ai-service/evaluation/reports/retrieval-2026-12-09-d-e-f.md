# Arama ölçümü: d-e-f (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `29a03ce` · bayraklar: DEDUPE_THRESHOLD=0.9, EMBEDDING_MODEL=intfloat/multilingual-e5-small, EVIDENCE_LAYERS=on, RAG_AUTH_DISABLED=true, RERANK_ENABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.618 | 0.662 | 0.750 | 0.657 | 0.625 | 3677.3 | 8096.7 |
| kind: cross_lingual | 28 | 0.464 | 0.500 | 0.571 | 0.497 | — | 3856.6 | 7880.0 |
| kind: exact_term | 14 | 0.857 | 0.929 | 1.000 | 0.911 | — | 4456.9 | 7797.0 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 249.3 | 6959.2 |
| kind: paraphrase | 15 | 0.600 | 0.600 | 0.733 | 0.630 | — | 6764.2 | 8470.2 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.776 | — | 2712.0 | 2945.1 |
| dil: en->en | 25 | 0.696 | 0.739 | 0.870 | 0.748 | 0.500 | 5834.7 | 8409.3 |
| dil: tr->en | 37 | 0.516 | 0.548 | 0.613 | 0.546 | 0.667 | 3260.7 | 7880.0 |
| dil: tr->tr | 14 | 0.714 | 0.786 | 0.857 | 0.752 | — | 2345.5 | 2945.1 |
