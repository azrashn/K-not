# Arama ölçümü: taban-rag (2026-12-09)

- Hat: `rag` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 62/76 · 14 soru atlandı
- Kod: `ed97f1b` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 62 | 0.463 | 0.630 | 0.704 | 0.556 | 1.000 | 181.2 | 377.9 |
| kind: cross_lingual | 28 | 0.250 | 0.429 | 0.536 | 0.351 | — | 214.6 | 377.9 |
| kind: exact_term | 14 | 0.857 | 0.929 | 0.929 | 0.893 | — | 104.6 | 704.8 |
| kind: no_answer | 8 | — | — | — | — | 1.000 | 96.0 | 147.1 |
| kind: paraphrase | 12 | 0.500 | 0.750 | 0.833 | 0.642 | — | 250.8 | 1619.0 |
| dil: en->en | 25 | 0.652 | 0.826 | 0.870 | 0.748 | 1.000 | 225.6 | 704.8 |
| dil: tr->en | 37 | 0.323 | 0.484 | 0.581 | 0.413 | 1.000 | 181.2 | 377.9 |
