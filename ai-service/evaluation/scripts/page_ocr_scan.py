"""Phase H measurement: how are the PDFs of a storage folder classified, and what would page OCR do?

    python evaluation/scripts/page_ocr_scan.py --storage <STORAGE_ROOT> [--ocr rapidocr] [--only <id,...>] --out report.json

Read-only: PDFs are read, never written. Without --ocr only the page classes are counted (no OCR runs).
With --ocr the sparse and garbled pages are OCRed and decided exactly as the ingestion does (knot_ingest.pages);
clean pages are never sent, and the script checks that their text equals the text of a run without OCR.
No page text is written to the report, only counts, per-page decisions and scores.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))

from knot_ingest.extraction import extract_pdf  # noqa: E402
from knot_ingest.ocr import OcrOptions, runner_for  # noqa: E402
from knot_ingest.pages import PageClass  # noqa: E402


def scan(path: Path, engine: str | None, thresholds=None) -> dict:
    data = path.read_bytes()
    t0 = time.perf_counter()
    off = extract_pdf(data, max_pages=2000, max_empty_page_ratio=1.0)
    t_off = time.perf_counter() - t0
    row = {"document": path.parent.name, "pages": off.page_count, "empty_pages": off.empty_pages,
           "seconds_without_ocr": round(t_off, 2)}
    if engine is None:
        # classification only: run the page-level path with an OCR runner that reads nothing
        opts = OcrOptions(run=lambda *a: {}, pages=True, max_pages=100000, thresholds=thresholds)
    else:
        opts = OcrOptions(run=runner_for(engine), pages=True, max_pages=100000, dpi=150, thresholds=thresholds)
    t1 = time.perf_counter()
    on = extract_pdf(data, max_pages=2000, max_empty_page_ratio=1.0, ocr=opts)
    row["seconds_with_page_ocr"] = round(time.perf_counter() - t1, 2)
    classes = {c.value: 0 for c in PageClass}
    decided = {d.page: d for d in on.decisions}
    for d in on.decisions:
        classes[d.page_class.value] += 1
    row["clean"] = on.page_count - len(on.decisions)
    row["sparse"], row["garbled"] = classes["sparse"], classes["garbled"]
    row["ocr_pages"] = list(on.ocr_pages)
    row["clean_pages_identical"] = all(on.page_texts[i] == off.page_texts[i]
                                      for i in range(on.page_count) if (i + 1) not in decided)
    row["decisions"] = [d.log_fields() for d in on.decisions]
    return row


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--storage", required=True)
    ap.add_argument("--ocr", choices=["rapidocr", "tesseract"], default=None)
    ap.add_argument("--only", default="")
    ap.add_argument("--out", default="")
    args = ap.parse_args()
    only = {x for x in args.only.split(",") if x}
    rows = []
    for pdf in sorted((Path(args.storage) / "documents").glob("*/original.pdf")):
        if only and pdf.parent.name not in only:
            continue
        try:
            rows.append(scan(pdf, args.ocr))
        except Exception as exc:  # a damaged file is reported, not fatal
            rows.append({"document": pdf.parent.name, "error": type(exc).__name__})
    out = json.dumps({"engine": args.ocr, "documents": rows}, ensure_ascii=False, indent=1)
    if args.out:
        Path(args.out).write_text(out, encoding="utf-8")
    for r in rows:
        print({k: v for k, v in r.items() if k != "decisions"})


if __name__ == "__main__":
    main()
