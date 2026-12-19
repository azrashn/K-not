"""Beni kontrol et: "eksik terim" listesi yalnızca öğrencinin yazdığı kelimelerdir ve uzun bir iddia kısmen
bulunduğunda "kaynakta yok" denmez."""

from knot_rag.self_check import classify, own_missing_terms


def test_folded_and_translated_terms_map_back_to_the_students_words():
    claim = "Boru hattı birden fazla komutu örtüştüren bir tekniğidir."
    # "teknigidir": sözlük çevirisinin ASCII'ye katlanmış anahtarı; "operation", "every": çeviri kelimeleri
    assert own_missing_terms(claim, ["teknigidir", "operation", "every", "ortusturen"]) == ["tekniğidir", "örtüştüren"]


def test_terms_keep_the_students_spelling_and_acronyms():
    assert own_missing_terms("AVL ağacı dengeli kalır.", ["ağaci", "avl"]) == ["ağacı", "AVL"]


def test_a_word_the_student_did_not_write_is_never_listed():
    assert own_missing_terms("Yığın LIFO çalışır.", ["every", "completely"]) == []
    assert own_missing_terms("Yığın LIFO çalışır.", ["stack"]) == ["Yığın"]  # the glossary puts it back


SRC = ("Bir yığın veri yapısında eleman ekleme işlemi push, eleman çıkarma işlemi pop olarak adlandırılır "
       "ve her iki işlem de sabit zamanda çalışır.")


def _evidence(text):
    return [{"id": "a", "text": text, "material_id": "m", "title": "L", "location": {"page": 2}}]


def test_long_claim_mostly_in_one_passage_is_partly_found_not_missing():
    claim = "Yığında push ekleme, pop çıkarma işlemidir ve ikisi de sabit zamanda tamamlanır, bu yüzden çok hızlıdır."
    result = classify(claim, _evidence(SRC), same_language=True)
    assert result["label"] == "PARTIAL"
    assert result["missing_terms"]  # the words the source does not have are named
    assert all(t in claim.lower() or t in claim for t in own_missing_terms(claim, result["missing_terms"]))


def test_unrelated_claim_is_still_not_in_source():
    claim = "Kuantum bilgisayarlar fotonları uydular arasında anında taşır ve hiç enerji harcamaz."
    assert classify(claim, _evidence(SRC), same_language=True)["label"] == "NOT_IN_SOURCE"


def test_translation_words_are_put_back_through_the_glossary():
    assert own_missing_terms("Checksum işlemi hataları tespit eder.", ["operation", "sent"]) == ["işlemi"]
    assert own_missing_terms("UDP bağlantısızdır ve el sıkışma yapmaz.", ["perform", "handshake"]) == ["el sıkışma"]


def test_switching_is_not_translated_as_key():
    from knot_rag.self_check_translate import dictionary_translate
    assert dictionary_translate("Paket anahtarlama mesajları böler.", "en").startswith("packet switching")
    assert "key" in dictionary_translate("Açık anahtar şifreleme", "en")
