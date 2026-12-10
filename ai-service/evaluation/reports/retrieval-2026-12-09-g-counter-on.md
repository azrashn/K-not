# Arama ölçümü: g-counter-on (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 46/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, VIDEO_TIME_WEIGHT=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 46 | 0.500 | 0.643 | 0.691 | 0.580 | 0.750 | 384.5 | 2035.4 |
| kind: cross_lingual | 20 | 0.350 | 0.450 | 0.500 | 0.408 | — | 262.9 | 685.8 |
| kind: exact_term | 10 | 0.800 | 1.000 | 1.000 | 0.900 | — | 75.2 | 1429.2 |
| kind: no_answer | 4 | — | — | — | — | 0.750 | 95.9 | 589.6 |
| kind: paraphrase | 12 | 0.500 | 0.667 | 0.750 | 0.600 | — | 1560.0 | 2867.5 |
| dil: en->en | 18 | 0.647 | 0.765 | 0.824 | 0.718 | 0.000 | 995.3 | 2867.5 |
| dil: tr->en | 25 | 0.409 | 0.500 | 0.545 | 0.462 | 1.000 | 176.4 | 685.8 |
| dil: tr->tr | 3 | 0.333 | 1.000 | 1.000 | 0.667 | — | 262.2 | 476.9 |
