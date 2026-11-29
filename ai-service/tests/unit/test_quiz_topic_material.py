"""E2E Y1: a question rests on one material and the requested topic."""

import pytest

from knot_rag import quiz_checks as qc
from knot_rag.quiz_engine import check_single_material, topic_sources

HASH = {"material_id": "notes", "text": "Karma tablosu anahtarları bir karma fonksiyonu ile kovalara dağıtır. "
                                        "Kötü bir karma fonksiyonunda arama O(n) sürer."}
AVL = {"material_id": "slides", "text": "AVL ağacında ekleme sonrası denge döndürmelerle sağlanır. Döndürmeler O(1) sürer."}


def test_topic_keeps_only_sources_that_mention_it():
    sources = [{"source": 1, "text": HASH["text"]}, {"source": 2, "text": AVL["text"]}]
    assert [s["source"] for s in topic_sources(sources, "karma tabloları")] == [1]
    # No source mentions the topic: keep all rather than none.
    assert len(topic_sources(sources, "Bellman-Ford yöntemi")) == 2


def test_a_question_joining_two_materials_is_rejected():
    with pytest.raises(qc.QuizCheckError) as e:
        check_single_material("Karma tablolarında döndürmelerin süresi neye bağlıdır?", 2, [HASH, AVL])
    assert e.value.code == qc.ANSWER_NOT_IN_SOURCE
    assert "karma" in e.value.detail


def test_a_question_within_one_material_is_kept():
    check_single_material("Kötü bir karma fonksiyonunda arama ne kadar sürer?", 1, [HASH, AVL])
    check_single_material("AVL ağacında denge nasıl sağlanır?", 2, [HASH, AVL])


def test_pages_of_the_same_material_count_as_one():
    page2 = {"material_id": "notes", "text": "Zincirleme yönteminde çakışan anahtarlar listede tutulur."}
    check_single_material("Karma tablosunda zincirleme yöntemi çakışmaları nasıl çözer?", 3, [HASH, AVL, page2])
