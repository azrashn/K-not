"""Produce real lesson videos from real course PDFs and write one measurement table.

    python evaluation/lesson_video_bench.py --case "storage/documents/<id>/original.pdf|3,4|Chapter_3" [...] \
        --out evaluation/reports/lesson-video-<date>.md

A case is `pdf path | pages (comma separated, at most 3) | label` (pages of a presentation: its converted
source.pdf). Needs a local model (UNIFIED_LLM_*), Piper with its voice and ffmpeg (FFMPEG_PATH).
The table lists, per video: narrated pages, beats kept, beats dropped (with the reason), highlighted line
texts (to be checked by eye against the page), duration and production time. Whether a highlighted line is
the right one is a manual judgement: the report prints each line next to its sentence for that.
"""

import argparse
import json
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from knot_rag.lesson_video.config import LessonVideoSettings  # noqa: E402
from knot_rag.lesson_video.pipeline import produce  # noqa: E402
from knot_rag.lesson_video.store import JobStore, cache_key  # noqa: E402
from knot_rag.lesson_video.worker import PiperNarrator, production_services  # noqa: E402


def run_case(spec: str, lang: str, question: str, settings: LessonVideoSettings, store: JobStore, root: Path) -> dict:
    pdf, pages, label = [x.strip() for x in spec.split("|")]
    pdf_path = (root / pdf) if not Path(pdf).is_absolute() else Path(pdf)
    refs = [{"material_id": "pdf_bench", "version": "0" * 64, "storage_key": "documents/bench/original.pdf",
             "page": int(p), "label": f"{label} · s.{int(p)}"} for p in pages.split(",")]
    request = {"pages": refs, "question": question, "lang": lang, "answer_text": "", "course_id": "bench"}
    key = cache_key("bench", refs, question, lang, "bench", "bench", settings)
    job = {"id": "0" * 32, "key": key, "request": request}
    services = production_services(lambda ref: pdf_path)
    started = time.monotonic()
    try:
        meta = produce(job, settings, services, store, lambda stage, step: print(f"  [{step}/4] {stage}", flush=True))
        return {"label": label, "pages": pages, "ok": True, "meta": meta, "seconds": round(time.monotonic() - started, 1),
                "video": str(store.artifact_dir(key) / "video.mp4")}
    except Exception as exc:  # report, do not hide
        return {"label": label, "pages": pages, "ok": False, "error": f"{type(exc).__name__}: {getattr(exc, 'code', exc)}",
                "seconds": round(time.monotonic() - started, 1)}


NL = chr(10)


def table(results: list[dict], device: str) -> str:
    out = ["| Video | Sayfa | Beat | Düşen | Süre (sn) | Üretim (sn) | Cihaz |", "|---|---|---|---|---|---|---|"]
    for r in results:
        if r["ok"]:
            m = r["meta"]
            out.append(f"| {r['label']} | {r['pages']} | {m['beats']} | {m['dropped']} | {m['duration_ms'] / 1000:.1f} | {r['seconds']} | {device} |")
        else:
            out.append(f"| {r['label']} | {r['pages']} | - | - | - | {r['seconds']} | HATA {r['error']} |")
    out += ["", "## Beat ayrıntısı (vurgulanan satır elle kontrol edilecek)", ""]
    for r in results:
        if not r["ok"]:
            continue
        out.append(f"### {r['label']} (s.{r['pages']})")
        for i, b in enumerate(r["meta"]["beat_detail"], 1):
            out.append(f"{i}. s.{b['page']} · satır: `{b['line_text']}` · {b['support']}")
            out.append(f"   > {b['say']}")
        for d in r["meta"]["dropped_detail"]:
            out.append(f"- DÜŞTÜ ({d['label']}/{d['reason']}, eksik: {d['missing_terms']}): {d['say']}")
        out.append("")
    return NL.join(out)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--case", action="append", required=True)
    ap.add_argument("--lang", default="tr")
    ap.add_argument("--question", default="")
    ap.add_argument("--root", default=".")
    ap.add_argument("--device", default="GPU (Ollama) + CPU (Piper)")
    ap.add_argument("--keep", default="", help="copy videos here")
    ap.add_argument("--out", default="")
    args = ap.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        import os
        os.environ["LESSON_VIDEO_DIR"] = args.keep or tmp
        settings = LessonVideoSettings()
        store = JobStore(settings)
        results = []
        for spec in args.case:
            print("case:", spec, flush=True)
            results.append(run_case(spec, args.lang, args.question, settings, store, Path(args.root)))
        text = table(results, args.device)
        print(text)
        if args.out:
            Path(args.out).write_text(text, encoding="utf-8")
            Path(args.out).with_suffix(".json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0 if all(r["ok"] for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
