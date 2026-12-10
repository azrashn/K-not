# Arama ölçümü: d-capraz-dil-kapali (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `29a03ce` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, RERANK_CROSS_LINGUAL=false, RERANK_ENABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.588 | 0.647 | 0.721 | 0.631 | 0.625 | 560.5 | 7983.4 |
| kind: cross_lingual | 28 | 0.393 | 0.464 | 0.500 | 0.434 | — | 290.2 | 723.9 |
| kind: exact_term | 14 | 0.857 | 0.929 | 1.000 | 0.911 | — | 3612.5 | 7341.0 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 77.6 | 6661.1 |
| kind: paraphrase | 15 | 0.600 | 0.600 | 0.733 | 0.630 | — | 6635.0 | 8241.7 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.776 | — | 2653.5 | 2891.6 |
| dil: en->en | 25 | 0.696 | 0.739 | 0.870 | 0.748 | 0.500 | 5885.3 | 8138.7 |
| dil: tr->en | 37 | 0.452 | 0.516 | 0.548 | 0.489 | 0.667 | 290.2 | 723.9 |
| dil: tr->tr | 14 | 0.714 | 0.786 | 0.857 | 0.752 | — | 1312.4 | 2891.6 |
