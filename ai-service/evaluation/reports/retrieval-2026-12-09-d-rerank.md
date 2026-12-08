# Arama ölçümü: d-rerank (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `29a03ce` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, RERANK_ABSTAIN_BELOW=0, RERANK_ENABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.588 | 0.647 | 0.765 | 0.637 | 0.625 | 3591.8 | 7857.4 |
| kind: cross_lingual | 28 | 0.429 | 0.464 | 0.571 | 0.469 | — | 3742.2 | 7553.9 |
| kind: exact_term | 14 | 0.857 | 0.929 | 1.000 | 0.911 | — | 4409.2 | 7716.0 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 238.8 | 6912.0 |
| kind: paraphrase | 15 | 0.600 | 0.600 | 0.800 | 0.641 | — | 6676.9 | 8236.3 |
| kind: video | 11 | 0.636 | 0.818 | 0.909 | 0.715 | — | 2647.5 | 2917.4 |
| dil: en->en | 25 | 0.696 | 0.739 | 0.913 | 0.755 | 0.500 | 5794.0 | 8157.6 |
| dil: tr->en | 37 | 0.484 | 0.516 | 0.613 | 0.520 | 0.667 | 3131.2 | 7553.9 |
| dil: tr->tr | 14 | 0.643 | 0.786 | 0.857 | 0.705 | — | 2272.4 | 2917.4 |
