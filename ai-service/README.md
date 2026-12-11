# K-not RAG Service (WBS-3)

Internal Python service that answers student questions **only from their authorized course
materials** and returns structured, verifiable citations. The NestJS backend (WBS-4) is the only
caller; browsers never talk to this service.

```
Question → scoped retrieval (ChromaDB) → context selection → structured generation
         → schema validation → citation validation → support assessment → GroundedAnswer
```

| Doc | Content |
| --- | --- |
| [`docs/rag-architecture.md`](../docs/rag-architecture.md) | Components, data flow, design decisions, security |
| [`docs/rag-api-contract.md`](../docs/rag-api-contract.md) | Endpoints, schemas, full JSON examples, error codes |
| [`docs/rag-integration.md`](../docs/rag-integration.md) | Handoff for WBS-2, 4, 6, 7, 8 and the frontend |
| [`docs/rag-evaluation.md`](../docs/rag-evaluation.md) | Dataset, metric definitions, measured baseline, limitations |

## Local setup

Requires Python ≥ 3.11.

```bash
cd ai-service
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"                 # API, ChromaDB client, tests
pip install -e ".[embeddings]"          # + sentence-transformers (torch) for the real multilingual model
cp .env.example .env                    # then edit; load with `set -a; source .env; set +a`
```

### ChromaDB

The `chromadb` package ships a server:

```bash
chroma run --path ./.chroma --port 8000      # CHROMA_MODE=http (default)
```

For quick experiments without a server use `CHROMA_MODE=persistent` (local folder) or `memory`.

### Load demo data (until WBS-2 indexing is connected)

```bash
# Offline: lexical test embedder, no model download.
CHROMA_MODE=persistent EMBEDDING_BACKEND=hashing python -m knot_rag.devtools.seed tests/fixtures/corpus.json
```

The corpus mirrors the frontend mock documents (AVL slides, notes, hash tables) plus sorting
material and deliberate hazards (another course, another user's notes, a prompt-injection file).

### Run

```bash
uvicorn knot_rag.main:app --host 0.0.0.0 --port 8100
# OpenAPI: http://localhost:8100/docs
```

Without any LLM, `LLM_PROVIDER=extractive` runs the whole pipeline with a deterministic
sentence-extraction baseline (useful for demos and frontend integration; it is **not** an LLM).
A free local model works through `LLM_PROVIDER=openai_compatible` + Ollama
(`LLM_BASE_URL=http://localhost:11434/v1`).

**External providers are off by default ($0).** A non-loopback `LLM_BASE_URL` is refused at
start-up unless `LLM_ALLOW_EXTERNAL=true`, `LLM_BUDGET_USD > 0` and both
`LLM_PRICE_*_PER_MTOK` are set; approved providers run behind a hard budget cap. No external
provider is approved yet (docs/architecture/architecture-decisions.md §10).

```bash
curl -s localhost:8100/api/v1/rag/answer \
  -H "Authorization: Bearer $RAG_INTERNAL_API_TOKEN" -H "Content-Type: application/json" \
  -d '{"question":"AVL ağacında kaç temel rotasyon vardır?",
       "scope":{"user_id":"u-ayse","course_id":"veri-yapilari","document_ids":["doc-vy-hafta4","doc-vy-notlar"]}}'
```

## Tests

```bash
pytest                       # everything (no network, no model download)
pytest tests/unit            # mocked dependencies only
pytest -m integration        # real in-memory ChromaDB + FastAPI TestClient
pytest -m evaluation         # labelled evaluation set end-to-end
```

### Retrieval measurement (labelled set)

`evaluation/data/retrieval_labeled_v1.json` holds hand-labelled questions over real course material (page or video
time range as the expected source). `evaluation/retrieval_eval.py` runs the real search over a copy of a live Chroma
folder and writes `evaluation/reports/retrieval-<date>-<label>.json` plus a `.md` table (hit@1/3/k, MRR, no_answer
false positives, p50/p95 latency; by question kind and by language pair).

```bash
npm run eval:retrieval -- --chroma-path <folder with chroma.sqlite3> --label before          # from the repo root
npm run eval:retrieval -- --chroma-path <folder> --pipeline rag --label before-rag            # the older WBS pipeline
npm run eval:retrieval -- --chroma-path <folder> --label after --env RERANK_ENABLED=true      # a flag for one run
npm run eval:retrieval -- --compare evaluation/reports/retrieval-A.json evaluation/reports/retrieval-B.json
```

**Anyone who changes how search ranks, filters or merges results attaches a before and an after report** (same
dataset, same index, same pipeline) to the change. The set needs a model, so it does not run in CI. Labels and
caveats are described in the dataset's `about` / `caveats` fields; unit tests for the metrics are in
`tests/evaluation/test_retrieval_metrics.py`. Do not edit the labels to make a change look better: add a new
dataset version instead.

Evaluation report (see `docs/rag-evaluation.md`):

```bash
python -m knot_rag.evaluation.runner --corpus tests/fixtures/corpus.json \
  --dataset tests/fixtures/eval_dataset.json --embedding hashing --provider extractive
# Embedding model comparison (needs Hugging Face access):
python -m knot_rag.evaluation.compare_embeddings --candidates evaluation/embedding_candidates.json \
  --corpus tests/fixtures/corpus_v2.json --dataset tests/fixtures/eval_dataset_v2.json
# Against a real index + real LLM configured in the environment (refused unless approved, see above):
python -m knot_rag.evaluation.runner --dataset tests/fixtures/eval_dataset.json --provider env
# Offline grounding harness: constructed errors through the real validation layer ($0, no LLM):
python -m knot_rag.evaluation.grounding --corpus tests/fixtures/corpus_v2.json \
  --dataset tests/fixtures/eval_dataset_v2.json --out report.json
# Blind human labelling of real answers, then claim-level metrics:
python -m knot_rag.evaluation.claim_labels export --corpus tests/fixtures/corpus_v2.json \
  --dataset tests/fixtures/eval_dataset_v2.json --sheet sheet.jsonl --key key.jsonl
python -m knot_rag.evaluation.claim_labels score --sheet sheet.labelled.jsonl --key key.jsonl
```

## Layout

```
src/knot_rag/
  schemas/      Versioned Pydantic contracts (documents, retrieval, answer, errors)
  query/        Question validation / normalization (optional rewriter hook)
  retrieval/    Embedder + ChunkIndex ports, ChromaDB adapter, scoped RetrievalService
  context/      Deterministic dedup, ranking, token budget, delimited rendering
  generation/   LLM provider port + adapters, prompts, structured generator
  evidence/     Citation integrity mapper, support assessor (SIKI/GEVEŞEK/KOPUK), conflicts
  api/          FastAPI app: auth, request IDs, error envelope
  evaluation/   Metrics, runner, offline grounding harness, claim-labelling tool
  pipeline.py   RagService orchestration      bootstrap.py  composition root
src/knot_ingest/  WBS-2 ingestion, same deployable (mounted only with INGEST_ENABLED=true)
  extraction.py PDF validation + page text (pypdf, pinned)   normalize.py  c1 text rules
  chunking.py   offset-preserving chunks + pages.v1 artifact  pipeline.py   one job (§4 algorithm)
  worker.py     bounded in-process queue                      callbacks.py  sequenced NestJS events
  service.py    accept / delete / reconcile / verify          api.py        /api/v1/ingestion/*
tests/          unit/ integration/ evaluation/ fixtures/ ingest/
```

## Ingestion (WBS-2)

Contracts: `docs/architecture/wbs2-handoff.md`, `document-contract.md` (`ingest.v1`,
`pages.v1`), `document-lifecycle.md`. NestJS posts a job to `POST /api/v1/ingestion/jobs`;
the worker extracts page text, chunks it (`chunk.text == document_text[char_start:char_end]`),
embeds with the job's exact `EmbeddingConfiguration`, deletes the document's old chunks,
writes the new ones tagged `x_job_id`, verifies them by read-back, writes
`documents/{id}/pages.{indexing_version}.json`, and reports `SUCCEEDED` to NestJS. No OCR:
scanned PDFs fail with `NO_TEXT_LAYER`. The worker is in-memory (MVP): jobs lost on restart
are recovered by the NestJS sweeper and are idempotent.

```bash
pytest tests/ingest        # HashingEmbedder (mock embeddings), in-memory Chroma, callback stub
python tests/ingest/fixtures/make_pdfs.py   # regenerate fixture PDFs (needs reportlab)
```

## Wrong options from the course (multiple choice)

The question model writes the question, the answer and its own wrong options. A wrong option that is
also true according to the sources, or a word the course never uses, is replaced by a term of the
course itself (`src/knot_rag/distractors.py`):

1. Terms (1-3 word noun phrases) are taken from the chosen source texts.
2. Those close in meaning to the answer are kept (the multilingual sentence embedder of retrieval).
3. Each is put into the answer's place in the source sentence and scored by a Turkish masked language
   model (how well it fits there).

The checks still decide: a term the sources state as true is never used.

- Method: DisGeM, Çavuşoğlu et al., Findings of EMNLP 2024, <https://github.com/obss/disgem>
  (Apache-2.0). No code is copied; the two stages (candidate generation, candidate selection with a
  masked language model) are implemented here for Turkish.
- Model: [`dbmdz/bert-base-turkish-cased`](https://huggingface.co/dbmdz/bert-base-turkish-cased)
  (BERTurk, MIT), about 440 MB, downloaded on first use into the Hugging Face cache. It needs
  `requirements-embeddings.txt` (torch, transformers). Without them, or with `QUIZ_DISTRACTORS=off`,
  only the question model's options are used.
- About 1 s per question on a CPU after loading; loading takes 15-45 s once per process.

## Board teacher voice (optional TTS)

The board explanation can be read aloud with local [Piper](https://github.com/rhasspy/piper)
voices. Internal routes (internal token; only the NestJS backend calls them):
`POST /api/v1/tts {text, lang: "tr"|"en"} → {key, duration_ms, cached}`,
`GET /api/v1/tts/audio/{key}.wav`, `GET /api/v1/tts/health`.

```bash
pip install -r requirements-tts.txt     # piper-tts 1.3.0 (onnxruntime + espeak-ng inside)
```

Set `TTS_KEY_SECRET` (at least 16 random characters) in `.env`; without it the routes answer
503. **Voice files are never committed** (`piper-voices/`, `tts-cache/` are git-ignored). Each
voice is a model and its settings, about 63 MB for a medium voice. Download once:

```bash
mkdir -p piper-voices && cd piper-voices
B=https://huggingface.co/rhasspy/piper-voices/resolve/main
curl -L -O $B/tr/tr_TR/dfki/medium/tr_TR-dfki-medium.onnx
curl -L -O $B/tr/tr_TR/dfki/medium/tr_TR-dfki-medium.onnx.json
curl -L -O $B/en/en_US/ryan/medium/en_US-ryan-medium.onnx
curl -L -O $B/en/en_US/ryan/medium/en_US-ryan-medium.onnx.json
```

PowerShell: `Invoke-WebRequest "$B/tr/tr_TR/dfki/medium/tr_TR-dfki-medium.onnx" -OutFile tr_TR-dfki-medium.onnx`
(the same for the other three files). Another voice: `<lang>/<lang_REGION>/<name>/<quality>/<lang_REGION>-<name>-<quality>.onnx`,
all voices at <https://huggingface.co/rhasspy/piper-voices>. `TTS_AUTO_DOWNLOAD=true` fetches a
missing voice once on first use instead (the first request is then slow).

**Licenses:** both default voices (`tr_TR-dfki-medium`, `en_US-ryan-medium`) are
**CC BY-NC-SA 4.0**: no commercial use, attribution required, derivatives under the same
license. A commercial deployment needs another voice; read its `MODEL_CARD` first.
`piper-tts` is GPL-3.0 (running it as a service is not distribution).

**Ahenk Cep (more natural Turkish voice, optional):** `pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-tts-ahenk.txt`,
then `npm run tts:install -- --engine ahenk` (downloads `student.pt`, `decoder.pt`, `ahenk_cep.py` into `TTS_AHENK_DIR`
= `./models/ahenk-cep`, git-ignored, sha256-pinned) and set `TTS_VOICE_TR=ahenk-cep`. English stays on Piper.
Weights are CC BY 4.0 (credit "Ahenk Cep, https://github.com/ozguradmin/ahenk-turkish-tts"); the voice is synthetic,
label it as AI. The voice name is part of the cache key, so switching never serves old audio.

**Cache:** the key is `HMAC-SHA256(TTS_KEY_SECRET, voice + text)`: the same text is synthesized
once and then served from `TTS_CACHE_DIR`, and a key cannot be computed from a text without the
secret. The cache is never cleaned automatically; delete old files when needed. Changing the
secret starts a new cache.

## Known limitations (summary)

- Support states come from explicit **lexical rules** (`citation-lexical-v2`: verbatim quote,
  quoted-sentence coverage, numbers, negation, question relevance). A heuristic SIKI has
  `support_confirmed: false`. An optional LLM entailment judge (`SUPPORT_JUDGE=llm`) is
  implemented but not yet evaluated against human labels.
- Measured metrics so far use the offline hashing embedder and extractive baseline; the real
  multilingual models and a real LLM have **not** been evaluated (huggingface.co is blocked in
  the build environment; `compare_embeddings` reports them as BLOCKED).
- `RAG_MIN_SCORE` is unset by default and must be calibrated per embedding model.
- Highlight offsets exist only when the quoted text is found verbatim; PDF coordinates are not
  produced (WBS-2 would need to supply them).

Details: `docs/rag-evaluation.md` § Limitations.
