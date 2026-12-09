# Arama ölçümü: g-counter-off (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 46/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 46 | 0.476 | 0.619 | 0.667 | 0.556 | 0.750 | 365.8 | 2022.0 |
| kind: cross_lingual | 20 | 0.350 | 0.400 | 0.450 | 0.383 | — | 262.1 | 669.0 |
| kind: exact_term | 10 | 0.800 | 1.000 | 1.000 | 0.900 | — | 71.9 | 1413.9 |
| kind: no_answer | 4 | — | — | — | — | 0.750 | 87.4 | 581.7 |
| kind: paraphrase | 12 | 0.417 | 0.667 | 0.750 | 0.558 | — | 1501.6 | 2768.8 |
| dil: en->en | 18 | 0.588 | 0.765 | 0.824 | 0.688 | 0.000 | 961.6 | 2768.8 |
| dil: tr->en | 25 | 0.409 | 0.455 | 0.500 | 0.439 | 1.000 | 183.1 | 669.0 |
| dil: tr->tr | 3 | 0.333 | 1.000 | 1.000 | 0.667 | — | 235.6 | 456.1 |
