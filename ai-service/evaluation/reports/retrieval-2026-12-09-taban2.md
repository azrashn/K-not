# Arama ölçümü: taban2 (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `29a03ce` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.559 | 0.647 | 0.706 | 0.613 | 0.625 | 269.0 | 1806.1 |
| kind: cross_lingual | 28 | 0.393 | 0.464 | 0.500 | 0.434 | — | 101.6 | 674.5 |
| kind: exact_term | 14 | 0.786 | 0.929 | 0.929 | 0.857 | — | 219.0 | 1406.0 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 82.9 | 1128.5 |
| kind: paraphrase | 15 | 0.533 | 0.600 | 0.733 | 0.597 | — | 1010.4 | 2110.3 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.780 | — | 252.5 | 401.5 |
| dil: en->en | 25 | 0.652 | 0.739 | 0.826 | 0.715 | 0.500 | 603.5 | 2019.7 |
| dil: tr->en | 37 | 0.452 | 0.516 | 0.548 | 0.489 | 0.667 | 101.5 | 674.5 |
| dil: tr->tr | 14 | 0.643 | 0.786 | 0.857 | 0.720 | — | 182.6 | 401.5 |
