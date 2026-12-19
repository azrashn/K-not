from knot_rag.self_check_terms import key_terms

TEXTS = [
    "Yığın LIFO ilkesiyle çalışır. Yığına ekleme push işlemiyle yapılır. Örnek: tabak yığını.",
    "Yığından çıkarma pop işlemiyle yapılır. LIFO düzeninde son eklenen çıkar. Örnek durum.",
]


def test_terms_are_concepts_not_general_words():
    terms = key_terms(TEXTS)
    assert terms[0] == "LIFO" and "yığın" in terms
    assert not {"örnek", "yapılır", "çalışır", "durum"} & set(terms)


def test_a_word_seen_once_or_an_unreadable_text_gives_no_term():
    assert key_terms(["Tek geçen sözcükler burada duruyor."]) == []
    assert key_terms(["10.0.0.1 10.0.0.2 ::::: 255.255.0.0 //// 1111 2222"]) == []
