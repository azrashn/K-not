import pytest

from knot_rag import quiz_checks as qc
from knot_rag.distractors import _with_case, acronyms, is_acronym, terms, usable_option
from knot_rag.quiz_engine import check_option_forms, with_course_distractors, with_source_spelling

SOURCE = ("UDP bağlantı kurmadan veri gönderir. TCP güvenilir bir protokoldür. DNS alan adlarını çevirir. "
          "NAT tek adresi paylaştırır. Üç yinelenen onay alındığında yeniden gönderim yapılır.")


class Engine:
    def __init__(self, found):
        self.found = found

    def candidates(self, *args, **kwargs):
        return list(self.found)


def test_short_protocol_names_are_candidates_of_their_own():
    assert acronyms([SOURCE]) == ["UDP", "TCP", "DNS", "NAT"]
    assert is_acronym("IPv6") and not is_acronym("Pencere")


def test_a_word_beside_a_protocol_answer_is_replaced():
    draft = {"answer": "UDP", "quote": SOURCE, "question": "Hangisi?", "options": ["UDP", "güvenilir", "TCP", "veri"]}
    out = with_course_distractors(draft, Engine(["DNS", "NAT"]), [{"text": SOURCE}])
    assert out["options"] == ["UDP", "DNS", "TCP", "NAT"]


def test_cut_off_phrases_are_not_options():
    assert not usable_option("Zaman aşımını")
    assert not usable_option("Değerine ulaşınca")
    assert usable_option("düşünce")
    assert "pencere doğrusal" not in [t.lower() for t in terms(["Sonra pencere doğrusal olarak artırılır."])]


def test_a_garbled_numeric_option_takes_the_words_of_the_answer():
    draft = {"answer": "üç yinelenen onay", "quote": SOURCE, "question": "Kaç onay?",
             "options": ["üç yinelenen onay", "beş yinelenen onitur", "iki yinelenen onay", "dört yinelenen onay"]}
    out = with_course_distractors(draft, Engine(["yeniden gönderim"]), [{"text": SOURCE}])
    assert out["options"][1] == "beş yinelenen onay"


def test_a_term_the_draft_already_offers_is_not_put_in_twice():
    draft = {"answer": "UDP", "quote": SOURCE, "question": "Hangisi?", "options": ["UDP", "güvenilir", "TCP", "veri"]}
    out = with_course_distractors(draft, Engine(["TCP", "DNS", "NAT"]), [{"text": SOURCE}])
    assert out["options"] == ["UDP", "DNS", "TCP", "NAT"]


def test_a_protocol_name_keeps_its_capitals():
    assert _with_case("DHCP sunucusu", "durumsuz") == "DHCP sunucusu"
    assert _with_case("Paket kaybı", "durumsuz") == "paket kaybı"


def test_a_cut_piece_of_a_sentence_is_not_a_wrong_option():
    with pytest.raises(qc.QuizCheckError):
        check_option_forms(["paket kaybı", "bağlantısını", "gönderim", "bekleme"], 0)
    with pytest.raises(qc.QuizCheckError):
        check_option_forms(["bilgisayardaki", "ağ erişimi", "protokol", "bağlantı"], 1)


def test_options_that_share_the_ending_of_the_answer_pass():
    check_option_forms(["verisini", "başlığını", "adresini", "portunu"], 0)
    check_option_forms(["eşik", "pencere", "gidiş dönüş", "tampon"], 0)


def test_a_vowel_added_inside_the_answer_is_taken_out():
    draft = {"answer": "paketi kaybı", "quote": "Paket kaybı tıkanıklık işaretidir.", "options": ["paketi kaybı", "onay"]}
    out = with_source_spelling(draft)
    assert (out["answer"], out["options"]) == ("paket kaybı", ["paket kaybı", "onay"])
    same = {"answer": "veri iletimi", "quote": "Veri iletimi sağlanır.", "options": ["veri iletimi"]}
    assert with_source_spelling(same) == same
