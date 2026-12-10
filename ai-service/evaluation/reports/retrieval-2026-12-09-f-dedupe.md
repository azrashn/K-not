# Arama ölçümü: f-dedupe (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `29a03ce` · bayraklar: DEDUPE_THRESHOLD=0.9, EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.559 | 0.647 | 0.706 | 0.613 | 0.625 | 270.0 | 1849.0 |
| kind: cross_lingual | 28 | 0.393 | 0.464 | 0.500 | 0.434 | — | 106.7 | 749.5 |
| kind: exact_term | 14 | 0.786 | 0.929 | 0.929 | 0.857 | — | 243.1 | 1522.6 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 84.0 | 1172.6 |
| kind: paraphrase | 15 | 0.533 | 0.600 | 0.733 | 0.597 | — | 1033.0 | 2234.2 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.780 | — | 253.8 | 412.9 |
| dil: en->en | 25 | 0.652 | 0.739 | 0.826 | 0.715 | 0.500 | 643.5 | 2124.6 |
| dil: tr->en | 37 | 0.452 | 0.516 | 0.548 | 0.489 | 0.667 | 101.8 | 749.5 |
| dil: tr->tr | 14 | 0.643 | 0.786 | 0.857 | 0.720 | — | 187.9 | 412.9 |
