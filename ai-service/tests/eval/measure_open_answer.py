"""Başlangıç ölçümü: `python tests/eval/measure_open_answer.py [-v]` (ai-service klasöründen).

Mevcut 'Beni kontrol et' karşılaştırması ters yönde kullanılır: her ana nokta, yalnız öğrencinin
cevabından oluşan bir "kaynak"a karşı denetlenir. Model yok, sonuç tekrarlanabilir; yalnız sayar."""

import hashlib
import os
import sys

import chromadb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from open_answer_cases import CASES  # noqa: E402

from knot_rag.bootstrap import build_components  # noqa: E402
from knot_rag.config import Settings  # noqa: E402
from knot_rag.self_check import SelfCheck, self_check  # noqa: E402
from knot_rag.unified import Material, Projection, Segment, UnifiedIndex  # noqa: E402

GOT = {"IN_SOURCE": "VAR", "CONFLICTS": "CELISIYOR"}  # everything else: not said


def run():
    index = UnifiedIndex(build_components(Settings(embedding_backend="hashing")), chromadb.EphemeralClient())
    rows = []
    for n, (_question, answer, points) in enumerate(CASES):
        material = Material(id=f"pdf_a{n}", kind="PDF", title="Cevap", version="e" * 64)
        segment = Segment(id=hashlib.sha256(f"open{n}".encode()).hexdigest(), text=answer,
                          location={"kind": "page", "page": 1})
        index.upsert(Projection(course_id=f"open-{n}", material=material, segments=[segment]))
        for point, expected in points:
            body = SelfCheck(course_id=f"open-{n}", materials=[material], text=point)
            claim = self_check(index, body, translate=lambda texts, lang: [None] * len(texts))["claims"][0]
            rows.append((answer, point, expected, GOT.get(claim["label"], "EKSIK")))
    return rows


if __name__ == "__main__":
    os.environ["SELF_CHECK_JUDGE"] = "off"
    sys.stdout.reconfigure(encoding="utf-8")
    rows = run()
    count = lambda f: sum(1 for *_, e, g in rows if f(e, g))  # noqa: E731
    print({"nokta": len(rows), "dogru": count(lambda e, g: e == g),
           "soylenene_eksik": count(lambda e, g: e == "VAR" and g == "EKSIK"),
           "soylenmeyene_var": count(lambda e, g: e != "VAR" and g == "VAR"),
           "haksiz_celisiyor": count(lambda e, g: g == "CELISIYOR" and e != "CELISIYOR"),
           "celiski_yakalama": f"{count(lambda e, g: e == g == 'CELISIYOR')}/{count(lambda e, g: e == 'CELISIYOR')}"})
    if "-v" in sys.argv:
        for answer, point, expected, got in rows:
            if expected != got:
                print(f"   beklenen={expected:9} gelen={got:9} nokta: {point} | cevap: {answer}")
