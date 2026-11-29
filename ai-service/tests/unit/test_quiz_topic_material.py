"""E2E Y1: a question rests on one material and the requested topic."""

import pytest

from knot_rag import quiz_checks as qc
from knot_rag.quiz_engine import check_single_material, mentions_topic, topic_roots, topic_sources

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


def _numbered(*texts, source=1):
    return [{"id": i, "source": source, "text": t} for i, t in enumerate(texts, 1)]


# One lecture with two subjects: hashing first, then AVL trees.
LECTURE = _numbered(
    "Karma tablosu anahtarları kovalara dağıtır.",
    "Zincirleme yönteminde çakışan anahtarlar bağlı listede tutulur.",
    "Yük faktörü eleman sayısının kova sayısına oranıdır.",
    "Ağaçlar hiyerarşik veri yapılarıdır.",
    "İkili arama ağacında sol alt ağaç küçük anahtarları tutar.",
    "AVL ağacında her düğümün denge çarpanı en fazla birdir.",
    "Ekleme sonrası denge tek ya da çift döndürmeyle sağlanır.",
    "Döndürmeler sabit sürede yapılır.",
)


def test_a_sentence_near_a_topic_mention_is_on_topic():
    from knot_rag.quiz_engine import check_on_topic
    check_on_topic(LECTURE[1]["text"], LECTURE, "karma tabloları")  # names no topic term, one sentence away
    check_on_topic(LECTURE[0]["text"], LECTURE, "karma tabloları")


def test_a_sentence_of_another_subject_is_off_topic():
    from knot_rag.quiz_engine import check_on_topic
    with pytest.raises(qc.QuizCheckError) as e:
        check_on_topic(LECTURE[7]["text"], LECTURE, "karma tabloları", window=4)
    assert e.value.code == qc.OFF_TOPIC


def test_topic_check_is_skipped_when_the_text_never_names_the_topic():
    from knot_rag.quiz_engine import check_on_topic
    check_on_topic(LECTURE[7]["text"], LECTURE, "Bellman-Ford yöntemi")
    check_on_topic("Kaynakta olmayan bir cümle.", LECTURE, "karma tabloları")


def test_a_derived_word_is_not_a_mention_of_the_topic():
    # Veri Yapıları retest: "Karmaşıklık Özeti" on the AVL slide counted as "karma", and its
    # "Kümeleme analizi" sentence became a "karma tabloları" question.
    slide = {"source": 2, "text": "Karmaşıklık Özeti. Döndürmeler O(1) sürer; "
                                  "Kümeleme analizinde O(n²) karşılaştırma gerekir."}
    sources = [{"source": 1, "text": HASH["text"]}, slide]
    assert [s["source"] for s in topic_sources(sources, "karma tabloları")] == [1]


@pytest.mark.parametrize("topic,text", [
    ("karma tabloları", "Uygulamada karma tablolarının temeli"),
    ("karma tabloları", "her karma tablosunda kaçınılmazdır"),
    ("AVL ağacı", "AVL ağaçlarında döndürme"),
    ("yük faktörü", "Yük faktörü α = n / m"),
    ("TCP congestion control", "congested routers drop packets"),
])
def test_inflected_forms_still_mention_the_topic(topic, text):
    assert mentions_topic(topic_roots(topic), text)


@pytest.mark.parametrize("topic,text", [
    ("karma tabloları", "Karmaşıklık Özeti"),
    ("yük faktörü", "Yükseklik her zaman log n"),
])
def test_other_words_with_the_same_start_do_not(topic, text):
    assert not mentions_topic(topic_roots(topic), text)
