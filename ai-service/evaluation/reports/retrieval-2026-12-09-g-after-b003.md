# Arama ölçümü: g-after-b003 (2026-12-09)

- Hat: `unified` · k = 6 · gömme modeli: `intfloat/multilingual-e5-small`
- Veri: `retrieval_labeled_v1.json` (sha256 d1ffaba7ad87) · çalışan soru: 11/76 · atlanan yok
- Kod: `dbe098c` · bayraklar: EMBEDDING_MODEL=intfloat/multilingual-e5-small, RAG_AUTH_DISABLED=true, VIDEO_TIME_BOOST=0.03, VIDEO_TIME_WEIGHT=true

| Grup | n | hit@1 | hit@3 | hit@k | mrr | no_answer_false_positive | latency_p50_ms | latency_p95_ms |
|---|---|---|---|---|---|---|---|---|
| tümü | 11 | 0.727 | 1.000 | 1.000 | 0.818 | — | 1938.1 | 4337.5 |
| kind: video | 11 | 0.727 | 1.000 | 1.000 | 0.818 | — | 1938.1 | 4337.5 |
| dil: tr->tr | 11 | 0.727 | 1.000 | 1.000 | 0.818 | — | 1938.1 | 4337.5 |
