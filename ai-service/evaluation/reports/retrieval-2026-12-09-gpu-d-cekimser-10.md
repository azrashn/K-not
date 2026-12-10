# Arama ölçümü: gpu-d-cekimser-10 (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, RERANK_CANDIDATES=10, RERANK_ENABLED=true
- Cihaz: torch 2.11.0+cu128 · GPU: NVIDIA GeForce RTX 5060 Laptop GPU · GPU tepe bellek: 2787 MB

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.603 | 0.662 | 0.735 | 0.645 | 0.625 | 346.2 | 1989.0 |
| kind: cross_lingual | 28 | 0.464 | 0.500 | 0.536 | 0.488 | — | 315.1 | 902.3 |
| kind: exact_term | 14 | 0.786 | 0.929 | 1.000 | 0.875 | — | 327.0 | 1489.1 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 71.1 | 1263.9 |
| kind: paraphrase | 15 | 0.600 | 0.600 | 0.733 | 0.630 | — | 1138.9 | 2285.8 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.773 | — | 290.8 | 422.0 |
| dil: en->en | 25 | 0.652 | 0.739 | 0.870 | 0.726 | 0.500 | 813.7 | 2175.6 |
| dil: tr->en | 37 | 0.516 | 0.548 | 0.581 | 0.538 | 0.667 | 239.9 | 902.3 |
| dil: tr->tr | 14 | 0.714 | 0.786 | 0.857 | 0.750 | — | 230.4 | 422.0 |
