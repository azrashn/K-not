"""Pure metric functions for the labelled retrieval set (no model, no index, no I/O).

A *returned item* is what the search handed to the answer context, in rank order:
    {"material": "<alias>", "page_start": int, "page_end": int}            (PDF / PPTX / TXT page)
    {"material": "<alias>", "start_ms": int, "end_ms": int}                (video segment)
A *label* (relevant entry) is {"material", "page"} or {"material", "start_ms", "end_ms"}.

Matching rules (plan, Faz C):
  * page label  : same material and label page inside the item's page range;
  * video label : same material and the item's time range overlaps the label range
                  (touching ends do not count: the overlap must be longer than zero).
"""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Iterable, Sequence

ANSWERABLE_EXCLUDED_KIND = "no_answer"


def ranges_overlap(a_start: int, a_end: int, b_start: int, b_end: int) -> bool:
    """True when the two half-open ranges share a stretch longer than zero."""
    return min(a_end, b_end) - max(a_start, b_start) > 0


def item_matches(item: dict, label: dict) -> bool:
    if item.get("material") != label.get("material"):
        return False
    if "page" in label:
        if item.get("page_start") is None:
            return False
        end = item.get("page_end") if item.get("page_end") is not None else item["page_start"]
        return item["page_start"] <= label["page"] <= end
    if "start_ms" in label and "end_ms" in label:
        if item.get("start_ms") is None or item.get("end_ms") is None:
            return False
        return ranges_overlap(item["start_ms"], item["end_ms"], label["start_ms"], label["end_ms"])
    return False


def first_relevant_rank(returned: Sequence[dict], relevant: Sequence[dict]) -> int | None:
    """1-based rank of the first returned item matching any label, or None."""
    for rank, item in enumerate(returned, start=1):
        if any(item_matches(item, label) for label in relevant):
            return rank
    return None


def hit_at(rank: int | None, k: int) -> bool:
    return rank is not None and rank <= k


def reciprocal_rank(rank: int | None) -> float:
    return 0.0 if rank is None else 1.0 / rank


def percentile(values: Iterable[float], q: float) -> float | None:
    """Nearest-rank percentile (q in 0..100). None for an empty input."""
    data = sorted(values)
    if not data:
        return None
    index = max(1, math.ceil(q / 100.0 * len(data)))
    return data[index - 1]


def _ratio(num: int, den: int) -> float | None:
    return None if den == 0 else round(num / den, 4)


def summarize(results: Sequence[dict], k_context: int) -> dict:
    """results: [{"kind", "relevant", "returned", "latency_ms"}, ...].

    Answerable questions (kind != no_answer) give hit@1 / hit@3 / hit@k / MRR.
    no_answer questions give `abstained` (nothing returned) and `false_positive`
    (something was returned although the material holds no answer). Empty groups
    report None, never 0."""
    answerable = [r for r in results if r["kind"] != ANSWERABLE_EXCLUDED_KIND]
    no_answer = [r for r in results if r["kind"] == ANSWERABLE_EXCLUDED_KIND]
    ranks = [first_relevant_rank(r["returned"], r["relevant"]) for r in answerable]
    n = len(answerable)
    abstained = sum(1 for r in no_answer if not r["returned"])
    latencies = [r["latency_ms"] for r in results if r.get("latency_ms") is not None]
    return {
        "n": len(results),
        "n_answerable": n,
        "n_no_answer": len(no_answer),
        "hit@1": _ratio(sum(hit_at(x, 1) for x in ranks), n),
        "hit@3": _ratio(sum(hit_at(x, 3) for x in ranks), n),
        f"hit@k": _ratio(sum(hit_at(x, k_context) for x in ranks), n),
        "k": k_context,
        "mrr": None if n == 0 else round(sum(reciprocal_rank(x) for x in ranks) / n, 4),
        "no_answer_abstained": _ratio(abstained, len(no_answer)),
        "no_answer_false_positive": _ratio(len(no_answer) - abstained, len(no_answer)),
        "latency_p50_ms": _round(percentile(latencies, 50)),
        "latency_p95_ms": _round(percentile(latencies, 95)),
    }


def _round(x: float | None) -> float | None:
    return None if x is None else round(x, 1)


def group_by(results: Sequence[dict], key) -> dict[str, list[dict]]:
    groups: dict[str, list[dict]] = defaultdict(list)
    for r in results:
        groups[key(r)].append(r)
    return dict(sorted(groups.items()))


def breakdown(results: Sequence[dict], k_context: int) -> dict:
    return {
        "overall": summarize(results, k_context),
        "by_kind": {k: summarize(v, k_context) for k, v in group_by(results, lambda r: r["kind"]).items()},
        "by_lang": {
            k: summarize(v, k_context)
            for k, v in group_by(results, lambda r: f"{r['lang']}->{r['source_lang']}").items()
        },
    }


def validate_dataset(data: dict) -> list[str]:
    """Structural problems of a labelled set (empty list = fine). Does not judge label truth:
    that was checked by hand against the indexed text."""
    problems: list[str] = []
    kinds = {"exact_term", "paraphrase", "cross_lingual", "video", "no_answer"}
    langs = {"tr", "en"}
    seen: set[str] = set()
    courses = data.get("courses", {})
    for q in data.get("questions", []):
        qid = q.get("id", "?")
        if qid in seen:
            problems.append(f"{qid}: duplicate id")
        seen.add(qid)
        if q.get("kind") not in kinds:
            problems.append(f"{qid}: bad kind")
        if q.get("lang") not in langs or q.get("source_lang") not in langs:
            problems.append(f"{qid}: bad lang")
        if not str(q.get("question", "")).strip():
            problems.append(f"{qid}: empty question")
        course = courses.get(q.get("course"))
        if course is None:
            problems.append(f"{qid}: unknown course")
            continue
        relevant = q.get("relevant", [])
        if q.get("kind") == "no_answer" and relevant:
            problems.append(f"{qid}: no_answer must have no relevant entries")
        if q.get("kind") != "no_answer" and not relevant:
            problems.append(f"{qid}: needs at least one relevant entry")
        if q.get("kind") == "video" and not any("start_ms" in r for r in relevant):
            problems.append(f"{qid}: video question needs a time-range label")
        for r in relevant:
            if r.get("material") not in course.get("materials", {}):
                problems.append(f"{qid}: unknown material {r.get('material')!r}")
            if "page" in r:
                if not isinstance(r["page"], int) or r["page"] < 1:
                    problems.append(f"{qid}: bad page")
            elif "start_ms" in r and "end_ms" in r:
                if not (0 <= r["start_ms"] < r["end_ms"]):
                    problems.append(f"{qid}: bad time range")
            else:
                problems.append(f"{qid}: label needs page or start_ms/end_ms")
    return problems


COLUMNS = ["n", "hit@1", "hit@3", "hit@k", "mrr", "no_answer_false_positive", "latency_p50_ms", "latency_p95_ms"]


def _fmt(v) -> str:
    return "—" if v is None else (f"{v:.3f}" if isinstance(v, float) and abs(v) < 10 else str(v))


def render_table(report: dict) -> str:
    """Markdown table: overall, per kind, per language pair."""
    lines = ["| Grup | " + " | ".join(COLUMNS) + " |", "|---|" + "---|" * len(COLUMNS)]
    b = report["breakdown"]
    rows = [("tümü", b["overall"])]
    rows += [(f"kind: {k}", v) for k, v in b["by_kind"].items()]
    rows += [(f"dil: {k}", v) for k, v in b["by_lang"].items()]
    for name, s in rows:
        lines.append(f"| {name} | " + " | ".join(_fmt(s.get(c)) for c in COLUMNS) + " |")
    return "\n".join(lines)


def compare_reports(a: dict, b: dict) -> str:
    """Side-by-side markdown: metric of A, metric of B and B−A. Only metrics both runs measured."""
    cols = ["hit@1", "hit@3", "hit@k", "mrr", "no_answer_false_positive", "latency_p95_ms"]
    head = "| Grup | " + " | ".join(f"{c} A | {c} B | Δ" for c in cols) + " |"
    sep = "|---|" + "---|---|---|" * len(cols)
    lines = [head, sep]

    def groups(rep):
        br = rep["breakdown"]
        out = {"tümü": br["overall"]}
        out.update({f"kind: {k}": v for k, v in br["by_kind"].items()})
        out.update({f"dil: {k}": v for k, v in br["by_lang"].items()})
        return out

    ga, gb = groups(a), groups(b)
    for name in ga:
        if name not in gb:
            continue
        cells = []
        for c in cols:
            x, y = ga[name].get(c), gb[name].get(c)
            diff = "—" if x is None or y is None else f"{y - x:+.3f}"
            cells += [_fmt(x), _fmt(y), diff]
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    return "\n".join(lines)
