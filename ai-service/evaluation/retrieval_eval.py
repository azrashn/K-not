"""Labelled retrieval evaluation: runs the real search pipeline over evaluation/data/retrieval_labeled_v1.json
and reports hit@1 / hit@3 / hit@k / MRR / no_answer false positives / latency, split by question kind and
by language pair.

    # from ai-service/ (the Python venv of the service)
    python evaluation/retrieval_eval.py --chroma-path <dir of the live .chroma> --label baseline
    python evaluation/retrieval_eval.py --chroma-path <dir> --label rerank --env RERANK_ENABLED=true
    python evaluation/retrieval_eval.py --compare evaluation/reports/retrieval-A.json evaluation/reports/retrieval-B.json
    npm run eval:retrieval -- --chroma-path <dir> --label baseline         (from the repo root)

Pipelines (`--pipeline`):
  unified  (default) what the chat uses: knowledge/search (`knot_rag.unified.UnifiedIndex.search`) over the
           `knot_unified_<fingerprint>` collection. Materials of the course are the scope.
  rag      the older WBS pipeline (`RetrievalService.retrieve`, RRF of dense + lexical) over `knot_chunks_v1`.
           Used by POST /courses/:id/answers. Video questions are skipped: videos are not in that collection.

The index is never touched: the Chroma folder is copied to a temporary directory first (`--no-copy` opts out)
and the same copy serves every question. The embedding model is the one configured by the EMBEDDING_* variables
(defaults = the ADR-010 model, multilingual-e5-small); nothing here calls an LLM.

Flags for later changes (reranking, evidence layers, near-duplicate removal) are read from the environment, and
`--env KEY=VALUE` sets them for this run; every RAG_/RETRIEVAL_/RERANK_/EVIDENCE_/DEDUPE_/LINK_ variable that is
set is written into the report's `flags`, so two reports show exactly what differed.

Honesty notes: labels were checked by hand against the indexed text; latency includes the query embedding and is
measured after a warm-up call; a metric with no questions in its group is reported as null, never as 0.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
AI_SERVICE = HERE.parent
DEFAULT_DATASET = HERE / "data" / "retrieval_labeled_v1.json"
REPORT_DIR = HERE / "reports"
FLAG_PREFIXES = ("RAG_", "RETRIEVAL_", "RERANK_", "EVIDENCE_", "DEDUPE_", "LINK_", "VIDEO_", "EMBEDDING_MODEL")
# ADR-010 defaults (ai-service/.env.example); only applied when the variable is not set.
DEFAULT_ENV = {
    "RAG_AUTH_DISABLED": "true",
    "CHROMA_MODE": "persistent",
    "EMBEDDING_BACKEND": "sentence_transformers",
    "EMBEDDING_MODEL": "intfloat/multilingual-e5-small",
    "EMBEDDING_QUERY_PREFIX": "query: ",
    "EMBEDDING_DOCUMENT_PREFIX": "passage: ",
    "EMBEDDING_REVISION": "614241f622f53c4eeff9890bdc4f31cfecc418b3",
    "LLM_PROVIDER": "extractive",
}
UNIFIED_K = 6  # the unified search hands at most max(6, explicit) evidence items to the answer


def _load_metrics():
    spec = importlib.util.spec_from_file_location("retrieval_metrics", HERE / "retrieval_metrics.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


rm = _load_metrics()


# ───────────────────────── index access ─────────────────────────

def item_from_location(alias: str, loc: dict, score=None) -> dict:
    """Normalise a chunk location (page / slide / text section / video range) to the metric item shape."""
    kind = loc.get("kind")
    if kind == "video" or "start_ms" in loc:
        out = {"material": alias, "start_ms": loc["start_ms"], "end_ms": loc["end_ms"]}
    else:
        n = loc.get("page") or loc.get("slide") or loc.get("section")
        out = {"material": alias, "page_start": n, "page_end": n}
    if score is not None:
        out["score"] = round(float(score), 4)
    return out


def course_materials_unified(collection) -> dict[str, dict[str, dict]]:
    """{course_id: {material_id: {title, kind, version}}} from the non-deleted markers + chunk rows."""
    rows = collection.get(include=["metadatas"], limit=1_000_000)
    markers, info = {}, {}
    for m in rows["metadatas"]:
        key = (m["course_id"], m["material_id"])
        if m.get("marker"):
            if not m.get("deleted"):
                markers[key] = m["version"]
        elif "title" in m:
            info[key] = {"title": m["title"], "kind": m["kind"]}
    out: dict[str, dict[str, dict]] = {}
    for (course, material), version in markers.items():
        if (course, material) in info:
            out.setdefault(course, {})[material] = {**info[(course, material)], "version": version}
    return out


def resolve_course(spec: dict, courses: dict[str, dict[str, dict]]) -> tuple[str, dict[str, str]] | None:
    """Pick the indexed course holding a material for every alias (title substring, unique per course).
    Returns (course_id, {material_id: alias}); ties resolve to the smallest course id for repeatability."""
    for course_id in sorted(courses):
        mats = courses[course_id]
        alias_of: dict[str, str] = {}
        ok = True
        for alias, needle in spec["materials"].items():
            found = [mid for mid, m in mats.items() if needle in m["title"]]
            if len(found) != 1:
                ok = False
                break
            alias_of[found[0]] = alias
        if ok:
            return course_id, alias_of
    return None


# ───────────────────────── pipelines ─────────────────────────

class UnifiedRunner:
    name = "unified"
    k = UNIFIED_K

    def __init__(self, components, chroma_client):
        from knot_rag.unified import UnifiedIndex, Search  # noqa: PLC0415

        self._Search = Search
        self.index = UnifiedIndex(components, client=chroma_client)
        self.collection = self.index.collection()
        self.courses = course_materials_unified(self.collection)

    def prepare(self, spec):
        res = resolve_course(spec, self.courses)
        if res is None:
            return None
        course_id, alias_of = res
        mats = [
            {"id": mid, "version": m["version"], "kind": m["kind"], "title": m["title"]}
            for mid, m in self.courses[course_id].items()
        ]
        # Materials of the course without an alias keep their title as the alias (they may still be returned).
        names = {mid: alias_of.get(mid, m["title"]) for mid, m in self.courses[course_id].items()}
        return {"course_id": course_id, "materials": mats, "names": names}

    def video_chunk_times(self, ctx, material_id):
        """Sorted (start_ms, end_ms) of the indexed transcript chunks of one video material."""
        rows = self.collection.get(
            where={"$and": [{"course_id": ctx["course_id"]}, {"material_id": material_id}, {"marker": False}]},
            include=["metadatas"], limit=100000)
        spans = []
        for m in rows["metadatas"]:
            loc = json.loads(m["location"])
            if "start_ms" in loc:
                spans.append((loc["start_ms"], loc["end_ms"]))
        return sorted(spans)

    def search(self, ctx, question, watching=None):
        extra_body = {}
        if watching:
            extra_body = {"active_material_id": watching["material_id"], "current_time_ms": int(watching["at_ms"])}
        body = self._Search(course_id=ctx["course_id"], materials=ctx["materials"], question=question, strategy="aligned", **extra_body)
        out = self.index.search(body)
        items = []
        for e in out["evidence"]:
            item = item_from_location(ctx["names"][e["material_id"]], e["location"], e.get("rank_score"))
            if "rerank" in e:
                item["rerank"] = e["rerank"]
            if e.get("duplicates"):
                item["duplicates"] = len(e["duplicates"])
            items.append(item)
        return items, {"clarification": bool(out.get("clarification")), "rerank_mode": out.get("debug", {}).get("rerank")}

    def warm(self):
        self.index.c.embedder.embed_query("warm up")

    def can_run(self, question, spec):
        return True


class RagRunner:
    name = "rag"

    def __init__(self, components, chroma_client):
        from knot_rag.schemas.retrieval import AuthorizedScope  # noqa: PLC0415

        self._Scope = AuthorizedScope
        self.service = components.rag.retrieval
        self.k = components.settings.retrieval.max_evidence
        col = chroma_client.get_collection(components.settings.chroma_collection)
        rows = col.get(include=["metadatas"], limit=1_000_000)
        self.docs: dict[str, dict[str, str]] = {}  # course_id -> {document_id: title}
        for m in rows["metadatas"]:
            self.docs.setdefault(m["course_id"], {})[m["document_id"]] = m.get("document_title", "")

    def prepare(self, spec):
        wanted = {a: n for a, n in spec["materials"].items() if not _is_video_alias(a, spec)}
        for course_id in sorted(self.docs):
            alias_of: dict[str, str] = {}
            ok = True
            for alias, needle in wanted.items():
                found = [d for d, t in self.docs[course_id].items() if needle in t]
                if len(found) != 1:
                    ok = False
                    break
                alias_of[found[0]] = alias
            if ok and alias_of:
                names = {d: alias_of.get(d, t) for d, t in self.docs[course_id].items()}
                scope = self._Scope(user_id="eval", course_id=course_id, document_ids=list(self.docs[course_id]))
                return {"scope": scope, "names": names}
        return None

    def search(self, ctx, question, watching=None):
        result = self.service.retrieve(question, ctx["scope"])
        items = []
        for h in result.hits[: self.k]:
            loc = h.chunk.location
            items.append({
                "material": ctx["names"][h.chunk.document.document_id],
                "page_start": loc.page_start, "page_end": loc.page_end,
                **({"score": round(float(h.score), 4)} if h.score is not None else {}),
            })
        return items, {}

    def warm(self):
        self.service._embedder.embed_query("warm up")

    def can_run(self, question, spec):
        # Videos are not indexed in knot_chunks_v1: a video label cannot be found there.
        return not any("start_ms" in r for r in question["relevant"]) and question["kind"] != "video"


def _is_video_alias(alias: str, spec: dict) -> bool:
    return "video" in alias


# ───────────────────────── run / report ─────────────────────────

def git_commit() -> str | None:
    try:
        out = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=AI_SERVICE, capture_output=True, text=True, timeout=10)
        return out.stdout.strip() or None
    except Exception:
        return None


def apply_env(pairs: list[str]) -> None:
    for key, value in DEFAULT_ENV.items():
        os.environ.setdefault(key, value)
    for pair in pairs:
        key, _, value = pair.partition("=")
        if not key or not _:
            raise SystemExit(f"--env expects KEY=VALUE, got {pair!r}")
        os.environ[key] = value


def collect_flags() -> dict[str, str]:
    return {k: v for k, v in sorted(os.environ.items()) if k.startswith(FLAG_PREFIXES) and k != "RAG_INTERNAL_API_TOKEN"}


def resolve_watching(entry: dict, question: dict, runner, ctx) -> dict | None:
    """{"material_id", "at_ms"} for one watching entry, or None when the video is not indexed.

    `at`: an integer (ms), "end+<N>s" (N seconds after the labelled answer range ends), or "mid" (the median
    midpoint of the video's transcript chunks: a moment that has nothing to do with the question)."""
    by_alias = {alias: mid for mid, alias in ctx["names"].items()}
    material_id = by_alias.get(entry["video"])
    if material_id is None:
        return None
    at = entry["at"]
    if isinstance(at, int):
        return {"material_id": material_id, "at_ms": at}
    if at.startswith("end+") and at.endswith("s"):
        ends = [r["end_ms"] for r in question["relevant"] if "end_ms" in r and r["material"] == entry["video"]]
        if not ends:
            return None
        return {"material_id": material_id, "at_ms": max(ends) + int(at[4:-1]) * 1000}
    if at == "mid":
        spans = runner.video_chunk_times(ctx, material_id)
        if not spans:
            return None
        mids = sorted((a + b) // 2 for a, b in spans)
        return {"material_id": material_id, "at_ms": mids[len(mids) // 2]}
    raise SystemExit(f"unknown watching position {at!r}")


def run(args) -> dict:
    data = json.loads(Path(args.dataset).read_text(encoding="utf-8"))
    problems = rm.validate_dataset(data)
    if problems:
        raise SystemExit("dataset is not valid:\n  " + "\n  ".join(problems))
    apply_env(args.env)
    sys.path.insert(0, str(AI_SERVICE / "src"))

    import chromadb  # noqa: PLC0415
    from knot_rag.bootstrap import build_components  # noqa: PLC0415
    from knot_rag.config import Settings  # noqa: PLC0415
    from knot_rag.generation.providers import ExtractiveBaselineProvider  # noqa: PLC0415

    source = Path(args.chroma_path or os.environ.get("CHROMA_PATH", "")).expanduser()
    if not (source / "chroma.sqlite3").exists():
        raise SystemExit(f"--chroma-path must point at a Chroma folder (chroma.sqlite3 not found in {source})")
    tmp = None
    path = source
    if not args.no_copy:
        tmp = tempfile.mkdtemp(prefix="retrieval-eval-")
        path = Path(tmp) / "chroma"
        shutil.copytree(source, path)
    try:
        os.environ["CHROMA_PATH"] = str(path)
        settings = Settings.from_env()
        client = chromadb.PersistentClient(path=str(path))
        components = build_components(settings, chroma_client=client, provider=ExtractiveBaselineProvider())
        runner = (UnifiedRunner if args.pipeline == "unified" else RagRunner)(components, client)
        runner.warm()
        contexts, results, rows, skipped = {}, [], [], []
        questions = data["questions"]
        watching_of: dict[str, dict] = {}
        if args.watching:
            if args.pipeline != "unified":
                raise SystemExit("--watching needs --pipeline unified")
            wdata = json.loads(Path(args.watching).read_text(encoding="utf-8"))
            by_id = {q["id"]: q for q in questions}
            entries = [e for e in wdata["entries"] if not args.watching_set or e["set"] in args.watching_set]
            questions = [by_id[e["id"]] for e in entries]
            watching_of = {e["id"]: e for e in entries}
        if args.kind:
            questions = [q for q in questions if q["kind"] in args.kind]
        if args.limit:
            questions = questions[: args.limit]
        for q in questions:
            spec = data["courses"][q["course"]]
            if q["course"] not in contexts:
                contexts[q["course"]] = runner.prepare(spec)
            ctx = contexts[q["course"]]
            if ctx is None or not runner.can_run(q, spec):
                skipped.append({"id": q["id"], "reason": "course_not_indexed" if ctx is None else "not_in_pipeline"})
                continue
            watch = None
            if watching_of:
                watch = resolve_watching(watching_of[q["id"]], q, runner, ctx)
                if watch is None:
                    skipped.append({"id": q["id"], "reason": "video_not_indexed"})
                    continue
            started = time.perf_counter()
            returned, extra = runner.search(ctx, q["question"], watching=watch) if watch else runner.search(ctx, q["question"])
            if watch:
                extra = {**extra, "watching_at_ms": watch["at_ms"]}
            latency = (time.perf_counter() - started) * 1000
            results.append({**q, "returned": returned, "latency_ms": latency})
            rank = rm.first_relevant_rank(returned, q["relevant"])
            rows.append({"id": q["id"], "kind": q["kind"], "lang": q["lang"], "source_lang": q["source_lang"],
                         "rank": rank, "returned_n": len(returned), "latency_ms": round(latency, 1),
                         "top": returned[:3], **extra})
        return {
            "meta": {
                **_device_info(),
                "date": date.today().isoformat(), "label": args.label, "pipeline": runner.name,
                "git_commit": git_commit(), "dataset": Path(args.dataset).name,
                "dataset_sha256_12": hashlib.sha256(Path(args.dataset).read_bytes()).hexdigest()[:12],
                "n_questions_in_dataset": len(data["questions"]), "n_run": len(results), "skipped": skipped,
                "k_context": runner.k, "embedding_model": settings.embedding_model,
                "flags": collect_flags(), "index_copied": not args.no_copy,
                "python": sys.version.split()[0],
            },
            "breakdown": rm.breakdown(results, runner.k),
            "items": rows,
        }
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


def _device_info() -> dict:
    """Torch build and, on a CUDA machine, the GPU and its peak memory use during this run (None = no torch/CUDA)."""
    try:
        import torch  # noqa: PLC0415

        cuda = torch.cuda.is_available()
        return {
            "torch": torch.__version__,
            "gpu": torch.cuda.get_device_name(0) if cuda else None,
            "gpu_peak_mb": round(torch.cuda.max_memory_allocated() / 2**20) if cuda else None,
        }
    except Exception:  # noqa: BLE001 - informational only
        return {"torch": None, "gpu": None, "gpu_peak_mb": None}


def write_report(report: dict, out_dir: Path) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = report["meta"]
    base = out_dir / f"retrieval-{meta['date']}-{meta['label']}"
    jpath, mpath = base.with_suffix(".json"), base.with_suffix(".md")
    jpath.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    flags = ", ".join(f"{k}={v}" for k, v in meta["flags"].items()) or "(yok)"
    skipped = f"{len(meta['skipped'])} soru atlandı" if meta["skipped"] else "atlanan yok"
    md = [
        f"# Arama ölçümü: {meta['label']} ({meta['date']})", "",
        f"- Hat: `{meta['pipeline']}` · k = {meta['k_context']} · gömme modeli: `{meta['embedding_model']}`",
        f"- Veri: `{meta['dataset']}` (sha256 {meta['dataset_sha256_12']}) · çalışan soru: {meta['n_run']}/{meta['n_questions_in_dataset']} · {skipped}",
        f"- Kod: `{meta['git_commit']}` · bayraklar: {flags}",
        f"- Cihaz: torch {meta.get('torch')} · GPU: {meta.get('gpu') or 'yok (CPU)'} · GPU tepe bellek: {meta.get('gpu_peak_mb') if meta.get('gpu_peak_mb') is not None else '—'} MB", "",
        rm.render_table(report), "",
    ]
    mpath.write_text("\n".join(md), encoding="utf-8")
    return jpath, mpath


def compare(a_path: str, b_path: str) -> str:
    a = json.loads(Path(a_path).read_text(encoding="utf-8"))
    b = json.loads(Path(b_path).read_text(encoding="utf-8"))
    ma, mb = a["meta"], b["meta"]
    head = [
        f"# Karşılaştırma: A = {ma['label']} ({ma['pipeline']}, {ma['git_commit']}) · B = {mb['label']} ({mb['pipeline']}, {mb['git_commit']})", "",
        f"- A bayrakları: {ma['flags'] or '(yok)'}", f"- B bayrakları: {mb['flags'] or '(yok)'}",
    ]
    if ma["dataset_sha256_12"] != mb["dataset_sha256_12"]:
        head.append("- UYARI: iki çalıştırma farklı veri kümesiyle yapılmış; sayılar doğrudan karşılaştırılamaz.")
    if ma["pipeline"] != mb["pipeline"]:
        head.append("- UYARI: iki çalıştırma farklı arama hattında; fark kod değişikliğinden değil hattan gelir.")
    ia = {r["id"]: r["rank"] for r in a["items"]}
    changed = [(r["id"], ia.get(r["id"]), r["rank"]) for r in b["items"] if r["id"] in ia and ia[r["id"]] != r["rank"]]
    body = ["", rm.compare_reports(a, b), ""]
    if changed:
        body += ["## İlk doğru sonucun sırası değişen sorular (A → B)", "", "| soru | A | B |", "|---|---|---|"]
        body += [f"| {i} | {x or '—'} | {y or '—'} |" for i, x, y in changed]
    return "\n".join(head + body) + "\n"


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--dataset", default=str(DEFAULT_DATASET))
    p.add_argument("--pipeline", choices=["unified", "rag"], default="unified")
    p.add_argument("--chroma-path", help="folder holding chroma.sqlite3 (default: $CHROMA_PATH)")
    p.add_argument("--no-copy", action="store_true", help="read the index in place instead of from a temporary copy")
    p.add_argument("--label", default="run", help="short name used in the report file name")
    p.add_argument("--out-dir", default=str(REPORT_DIR))
    p.add_argument("--env", action="append", default=[], metavar="KEY=VALUE", help="set a flag for this run (repeatable)")
    p.add_argument("--watching", help="JSON of video moments (evaluation/data/retrieval_watching_v1.json): the listed questions are asked "
                   "with active_material_id + current_time_ms, as if the student were watching that video")
    p.add_argument("--watching-set", action="append", help="only these sets of the watching file (repeatable)")
    p.add_argument("--kind", action="append", help="only these question kinds (repeatable)")
    p.add_argument("--limit", type=int, help="only the first N questions (smoke test)")
    p.add_argument("--compare", nargs=2, metavar=("A.json", "B.json"), help="print a side-by-side table of two reports")
    args = p.parse_args(argv)
    if args.compare:
        sys.stdout.write(compare(*args.compare))
        return 0
    report = run(args)
    jpath, mpath = write_report(report, Path(args.out_dir))
    print(rm.render_table(report))
    print(f"\nreport: {jpath}\n        {mpath}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
