# Arama ölçümü: e-katman (2026-12-09)

- Hat: `rag` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 62/76 · 14 soru atlandı
- Kod: `29a03ce` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, EVIDENCE_LAYERS=on, RAG_AUTH_DISABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 62 | 0.463 | 0.630 | 0.704 | 0.556 | 1.000 | 77.4 | 197.3 |
| kind: cross_lingual | 28 | 0.250 | 0.429 | 0.536 | 0.351 | — | 79.5 | 130.9 |
| kind: exact_term | 14 | 0.857 | 0.929 | 0.929 | 0.893 | — | 51.1 | 108.7 |
| kind: no_answer | 8 | — | — | — | — | 1.000 | 76.5 | 103.6 |
| kind: paraphrase | 12 | 0.500 | 0.750 | 0.833 | 0.642 | — | 178.2 | 211.0 |
| dil: en->en | 25 | 0.652 | 0.826 | 0.870 | 0.748 | 1.000 | 103.6 | 207.1 |
| dil: tr->en | 37 | 0.323 | 0.484 | 0.581 | 0.413 | 1.000 | 76.5 | 130.9 |
