# Arama ölçümü: gpu-d-cekimser (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, RERANK_ENABLED=true
- Cihaz: torch 2.11.0+cu128 · GPU: NVIDIA GeForce RTX 5060 Laptop GPU · GPU tepe bellek: 2887 MB

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.618 | 0.662 | 0.750 | 0.657 | 0.625 | 450.8 | 2353.1 |
| kind: cross_lingual | 28 | 0.464 | 0.500 | 0.571 | 0.497 | — | 347.9 | 1170.3 |
| kind: exact_term | 14 | 0.857 | 0.929 | 1.000 | 0.911 | — | 469.3 | 1644.3 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 64.0 | 1484.0 |
| kind: paraphrase | 15 | 0.600 | 0.600 | 0.733 | 0.630 | — | 1330.8 | 2528.6 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.776 | — | 376.2 | 506.4 |
| dil: en->en | 25 | 0.696 | 0.739 | 0.870 | 0.748 | 0.500 | 1075.0 | 2442.9 |
| dil: tr->en | 37 | 0.516 | 0.548 | 0.613 | 0.546 | 0.667 | 338.4 | 1170.3 |
| dil: tr->tr | 14 | 0.714 | 0.786 | 0.857 | 0.752 | — | 297.8 | 506.4 |
