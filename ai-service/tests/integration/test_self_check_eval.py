"""Değerlendirme seti bir daha geriye gitmesin: tests/eval/measure_self_check.py'nin ölçtüğü sayılar."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "eval"))
from measure_self_check import ANA, KONTROL, build, run, summary  # noqa: E402

from knot_rag.self_check_norm import repair_ocr  # noqa: E402
from knot_rag.self_check_synonyms import adapt  # noqa: E402


def test_counts_do_not_get_worse(monkeypatch):
    monkeypatch.setenv("SELF_CHECK_JUDGE", "off")
    index, material = build()
    main = summary(run(ANA, index, material))
    other = summary(run(KONTROL, index, material))
    for counts in (main, other):
        assert counts["haksiz_var"] == 0 and counts["haksiz_celisiyor"] == 0, counts
    assert main["dogru"] >= 18 and main["haksiz_yok"] == 0 and main["celiski_yakalama"] == "5/5", main
    assert other["dogru"] >= 8 and other["haksiz_yok"] <= 3 and other["celiski_yakalama"] == "3/3", other


def test_synonym_is_used_only_when_the_sources_lack_the_students_word():
    assert adapt("Cache daha süratlidir", ["Önbellek daha hızlıdır."])[0] == "onbellek daha hizlidir"
    assert adapt("Cache daha süratlidir", ["Cache daha süratlidir."])[0] == "Cache daha süratlidir"


def test_big_o_notation_is_not_treated_as_a_damaged_ligature():
    assert repair_ocr("karmaşıklık O(log n)", {"karmasiklik"}) == "karmaşıklık O(log n)"
