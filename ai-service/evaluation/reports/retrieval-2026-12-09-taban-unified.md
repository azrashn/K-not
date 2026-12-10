# Arama ölçümü: taban-unified (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `ed97f1b` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.559 | 0.647 | 0.706 | 0.613 | 0.625 | 930.7 | 4954.0 |
| kind: cross_lingual | 28 | 0.393 | 0.464 | 0.500 | 0.434 | — | 718.3 | 2053.0 |
| kind: exact_term | 14 | 0.786 | 0.929 | 0.929 | 0.857 | — | 2169.6 | 7184.5 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 168.5 | 1800.9 |
| kind: paraphrase | 15 | 0.533 | 0.600 | 0.733 | 0.597 | — | 2818.9 | 12208.5 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.780 | — | 439.6 | 770.5 |
| dil: en->en | 25 | 0.652 | 0.739 | 0.826 | 0.715 | 0.500 | 2946.4 | 7184.5 |
| dil: tr->en | 37 | 0.452 | 0.516 | 0.548 | 0.489 | 0.667 | 724.0 | 2157.5 |
| dil: tr->tr | 14 | 0.643 | 0.786 | 0.857 | 0.720 | — | 361.4 | 770.5 |
