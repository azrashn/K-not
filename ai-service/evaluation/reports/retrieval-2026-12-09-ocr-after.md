# Arama ölçümü: ocr-after (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `f8a8963` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.574 | 0.662 | 0.721 | 0.626 | 0.625 | 287.5 | 1832.2 |
| kind: cross_lingual | 28 | 0.393 | 0.464 | 0.500 | 0.436 | — | 112.3 | 882.2 |
| kind: exact_term | 14 | 0.857 | 1.000 | 1.000 | 0.917 | — | 241.5 | 1472.0 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 92.2 | 1332.6 |
| kind: paraphrase | 15 | 0.533 | 0.600 | 0.733 | 0.597 | — | 1031.8 | 2367.3 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.780 | — | 263.1 | 389.5 |
| dil: en->en | 25 | 0.696 | 0.783 | 0.870 | 0.751 | 0.500 | 667.3 | 2289.7 |
| dil: tr->en | 37 | 0.452 | 0.516 | 0.548 | 0.490 | 0.667 | 109.1 | 882.2 |
| dil: tr->tr | 14 | 0.643 | 0.786 | 0.857 | 0.720 | — | 200.4 | 389.5 |
