# Arama ölçümü: gpu-taban (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 76/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true
- Cihaz: torch 2.11.0+cu128 · GPU: NVIDIA GeForce RTX 5060 Laptop GPU · GPU tepe bellek: 458 MB

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 76 | 0.559 | 0.647 | 0.706 | 0.613 | 0.625 | 189.4 | 1710.7 |
| kind: cross_lingual | 28 | 0.393 | 0.464 | 0.500 | 0.434 | — | 67.3 | 589.6 |
| kind: exact_term | 14 | 0.786 | 0.929 | 0.929 | 0.857 | — | 177.5 | 1332.1 |
| kind: no_answer | 8 | — | — | — | — | 0.625 | 51.8 | 1034.5 |
| kind: paraphrase | 15 | 0.533 | 0.600 | 0.733 | 0.597 | — | 944.6 | 2076.4 |
| kind: video | 11 | 0.727 | 0.818 | 0.909 | 0.780 | — | 182.4 | 316.4 |
| dil: en->en | 25 | 0.652 | 0.739 | 0.826 | 0.715 | 0.500 | 573.0 | 1962.5 |
| dil: tr->en | 37 | 0.452 | 0.516 | 0.548 | 0.489 | 0.667 | 65.8 | 589.6 |
| dil: tr->tr | 14 | 0.643 | 0.786 | 0.857 | 0.720 | — | 129.3 | 316.4 |
