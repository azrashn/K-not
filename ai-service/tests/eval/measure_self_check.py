"""Ölçüm: `python tests/eval/measure_self_check.py [-v]` (ai-service klasöründen).

Gerçek Chroma + hashing gömme; model çevirisi ve hakem KAPALI (yerel model gerektirmez, sonuç
tekrarlanabilir). Yüzde yazmaz, yalnızca sayar."""

import hashlib
import os
import sys

import chromadb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from self_check_cases import ANA, KONTROL, SOURCES  # noqa: E402

from knot_rag.bootstrap import build_components  # noqa: E402
from knot_rag.config import Settings  # noqa: E402
from knot_rag.self_check import SelfCheck, self_check  # noqa: E402
from knot_rag.unified import Material, Projection, Segment, UnifiedIndex  # noqa: E402

GOT = {"IN_SOURCE": "VAR", "PARTIAL": "KISMEN", "NOT_IN_SOURCE": "YOK", "CONFLICTS": "CELISIYOR",
       "UNCHECKED": "BAKILAMADI"}


def build():
    index = UnifiedIndex(build_components(Settings(embedding_backend="hashing")), chromadb.EphemeralClient())
    material = Material(id="pdf_eval", kind="PDF", title="Ders notu", version="e" * 64)
    segments = [Segment(id=hashlib.sha256(f"eval{i}".encode()).hexdigest(), text=t,
                        location={"kind": "page", "page": i + 1}) for i, t in enumerate(SOURCES)]
    index.upsert(Projection(course_id="eval-course", material=material, segments=segments))
    return index, material


def run(cases, index, material):
    rows = []
    for text, expected in cases:
        body = SelfCheck(course_id="eval-course", materials=[material], text=text)
        claim = self_check(index, body, translate=lambda texts, lang: [None] * len(texts))["claims"][0]
        rows.append((text, expected, GOT[claim["label"]]))
    return rows


def summary(rows):
    count = lambda f: sum(1 for _, e, g in rows if f(e, g))  # noqa: E731
    conflicts = count(lambda e, g: e == "CELISIYOR")
    return {
        "toplam": len(rows),
        "dogru": count(lambda e, g: e == g),
        "haksiz_yok": count(lambda e, g: g == "YOK" and e in ("VAR", "KISMEN")),
        "haksiz_var": count(lambda e, g: g == "VAR" and e != "VAR"),
        "haksiz_celisiyor": count(lambda e, g: g == "CELISIYOR" and e != "CELISIYOR"),
        "celiski_yakalama": f"{count(lambda e, g: e == g == 'CELISIYOR')}/{conflicts}",
    }


if __name__ == "__main__":
    os.environ["SELF_CHECK_JUDGE"] = "off"
    sys.stdout.reconfigure(encoding="utf-8")
    index, material = build()
    for name, cases in (("ANA", ANA), ("KONTROL", KONTROL)):
        rows = run(cases, index, material)
        print(name, summary(rows))
        if "-v" in sys.argv:
            for text, expected, got in rows:
                if expected != got:
                    print(f"   beklenen={expected:10} gelen={got:10} {text}")
