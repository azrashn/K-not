"""Slide region (lesson_video/region.py) on hand-written `-bbox-layout` XML: no PDF, no Poppler, no model."""

from pathlib import Path
from xml.sax.saxutils import escape

import pytest
from PIL import Image

from knot_rag.lesson_video import region, render, script
from knot_rag.lesson_video.lines import LinesError, PageLine, PageLines, numbered_prompt, parse_bbox_layout

PDF = Path("unused.pdf")


def xml(*blocks) -> bytes:
    """blocks: lists of (text, x0, y0); a line is 20 pt high and 7 pt per character wide."""
    out = []
    for block in blocks:
        out.append("<block>")
        for text, x, y in block:
            words = "".join(f"<word>{escape(w)}</word>" for w in text.split())
            out.append(f'<line xMin="{x}" yMin="{y}" xMax="{x + 7 * len(text)}" yMax="{y + 20}">{words}</line>')
        out.append("</block>")
    return ('<html xmlns="http://www.w3.org/1999/xhtml"><body><doc><page width="960" height="540"><flow>'
            + "".join(out) + "</flow></page></doc></body></html>").encode("utf-8")


def crop_reader(page: PageLines):
    """Stands in for pdftotext on a cropped area: the lines whose middle lies inside a box."""
    def read(pdf, number, boxes):
        return " ".join(line.text for x0, y0, x1, y1 in boxes for line in page.all_lines
                        if x0 <= (line.x0 + line.x1) / 2 <= x1 and y0 <= (line.y0 + line.y1) / 2 <= y1)
    return read


def find(say: str, page: PageLines, line_index: int | None = None, reread=None) -> region.Choice:
    return region.find_region(say, page, line_index, PDF, 1, reread or crop_reader(page))


A1 = "DNS sorguları çoğunlukla UDP üzerinden taşınır"
A2 = ("TCP tıkanıklık denetimi ile ağ yoğunlaştığında gönderim hızını düşürür,", "kayıp azalınca pencereyi büyütür")
A3 = "Akış denetimi alıcının arabelleğinin taşmasını önler"

TEXT_PAGE = parse_bbox_layout(xml(
    [("Taşıma katmanı protokolleri", 50, 40)],
    [(A1, 50, 100)],
    [(A2[0], 50, 150), (A2[1], 50, 172)],
    [(A3, 50, 220)],
    [("UDP kaybolan paketleri yeniden göndermez", 50, 270)],
    [("TCP önce üçlü el sıkışma yapar", 50, 320)],
    [("Özet: " + A3, 50, 370)],
))


def table_page(*extra, rows=(("HTTP", "TCP", "80", "web sayfası gönderme"), ("DNS", "UDP", "53", "ad çözümleme"),
                             ("SMTP", "TCP", "25", "e-posta gönderme"))) -> PageLines:
    """One block per column, as Poppler often reports a table; `extra` are further blocks."""
    cells = (("Protokol", "Taşıma", "Port", "Görev"), *rows)
    columns = [[(row[c], 50 + 200 * c, 100 + 40 * r) for r, row in enumerate(cells)] for c in range(4)]
    return parse_bbox_layout(xml(*columns, *extra))


TABLE_PAGE = table_page()


def test_a1_one_line():
    found = find("DNS sorguları çoğunlukla UDP üzerinden taşınır.", TEXT_PAGE, 1)
    assert (found.kind, found.reason, len(found.boxes)) == (region.REGION, None, 1)
    x0, y0, x1, y1 = found.boxes[0]
    assert (x0, y0, y1) == (47.0, 97.0, 123.0) and x1 == 50 + 7 * len(A1) + 3


def test_a2_a_bullet_wrapped_over_two_lines_is_one_rectangle():
    say = "TCP tıkanıklık denetimi ile ağ yoğunlaştığında gönderim hızını düşürür, kayıp azalınca pencereyi büyütür."
    found = find(say, TEXT_PAGE)
    assert found.kind == region.REGION and len(found.boxes) == 1
    assert (found.boxes[0][1], found.boxes[0][3]) == (147.0, 195.0)


def test_a3_the_same_text_in_two_places_marks_both():
    found = find(A3 + ".", TEXT_PAGE, 4)
    assert (found.kind, found.reason) == (region.FULL_PAGE, region.AMBIGUOUS_REGION)
    assert [box[1] for box in found.boxes] == [217.0, 367.0]


def test_a4_two_separate_bullets_give_the_whole_page_and_todays_line():
    say = "UDP kaybolan paketleri yeniden göndermez, TCP ise önce üçlü el sıkışma yapar."
    found = find(say, TEXT_PAGE, 5)
    assert (found.kind, found.reason) == (region.FULL_PAGE, region.NO_CARRYING_REGION)
    assert [box[1] for box in found.boxes] == [267.0]
    assert find(say, TEXT_PAGE, None).boxes == ()


def test_a5_a_sentence_the_page_does_not_say_never_gets_a_scene():
    say = "QUIC protokolü şifrelemeyi Google sunucularında zorunlu tutar."
    kept, dropped = script.verify([script.Beat(say, 0, None)], [TEXT_PAGE])
    assert not kept and dropped
    assert find(say, TEXT_PAGE).kind != region.REGION


def test_b1_a_table_fact_takes_its_row_and_the_header_with_the_short_cell():
    assert "25" not in [line.text for line in TABLE_PAGE.lines]
    found = find("SMTP protokolü TCP taşıma ve 25 port ile e-posta gönderme görevini yapar.", TABLE_PAGE)
    assert found.kind == region.REGION and len(found.boxes) == 2
    header, row = found.boxes
    assert (header[1], row[1]) == (97.0, 217.0)
    assert row[0] <= 450 and row[2] >= 464                    # the "25" cell is inside the row's rectangle


@pytest.mark.parametrize("say", [
    "DNS, TCP taşıma protokolü ile web sayfası gönderir.",                        # b3: two rows mixed
    "SMTP, TCP taşıma protokolü ile 25 numaralı port üzerinden e-posta gönderir.",  # b4: words the table lacks
])
def test_b3_b4_on_a_page_with_a_table_an_unchecked_sentence_is_left_out(say):
    found = find(say, TABLE_PAGE, 0)
    assert (found.kind, found.reason, found.boxes) == (region.DROP, region.TABLE_REGION_NOT_FOUND, ())


def test_a_row_without_turkish_letters_is_not_accepted_on_its_acronyms_alone():
    page = table_page(rows=(("HTTP", "TCP", "80", "web"), ("DNS", "UDP", "53", "ad"), ("SMTP", "TCP", "25", "e-posta gönderme")))
    say = "HTTP, TCP taşıma ile e-posta gönderme yapar."      # every word is on the page, in two rows
    assert find(say, page).reason == region.TABLE_REGION_NOT_FOUND


def test_a_missing_word_that_stands_elsewhere_on_the_page_refuses_the_region():
    say = "İstemci sunucuya kimlik bilgisi içeren istek gönderir."
    row = [("Sunucuya kimlik bilgisi içeren istek gönderilir", 50, 100)]
    assert find(say, parse_bbox_layout(xml(row))).kind == region.REGION
    found = find(say, parse_bbox_layout(xml(row, [("İstemci", 50, 300)])))
    assert (found.kind, found.reason) == (region.FULL_PAGE, region.NO_CARRYING_REGION)


def test_a_run_never_takes_cells_of_two_table_rows():
    rows = region.table_rows(TABLE_PAGE.all_lines)
    row_of = {line: n for n, row in enumerate(rows) for line in row}
    assert len(rows) == 4
    assert all(len({row_of[l] for l in c.lines[c.header:]}) <= 1 for c in region.candidates(TABLE_PAGE.all_lines, rows))


@pytest.mark.parametrize("page, say, kind, reason", [
    (TEXT_PAGE, A1 + ".", region.FULL_PAGE, region.REREAD_MISMATCH),
    (TABLE_PAGE, "SMTP protokolü TCP taşıma ve 25 port ile e-posta gönderme görevini yapar.", region.DROP, region.TABLE_REGION_NOT_FOUND),
])
def test_a_rectangle_that_reads_differently_is_refused(page, say, kind, reason):
    found = find(say, page, reread=lambda pdf, number, boxes: "denetimi arabellek")
    assert (found.kind, found.reason) == (kind, reason)


def test_a_rectangle_that_cannot_be_read_again_is_refused():
    def broken(pdf, number, boxes):
        raise LinesError("pdftotext failed")

    found = find(A1 + ".", TEXT_PAGE, 1, broken)
    assert (found.kind, found.reason) == (region.FULL_PAGE, region.REREAD_FAILED)
    with pytest.raises(LinesError):
        region.poppler_reread(None)(PDF, 1, [(0, 0, 1, 1)])


def test_the_record_holds_boxes_to_two_decimals_and_no_score():
    record = region.Choice(region.REGION, ((1.234, 2.0, 3.5, 4.999),)).record()
    assert record == {"kind": "REGION", "boxes": [[1.23, 2.0, 3.5, 5.0]], "reason": None}


# ---- what the model sees is unchanged -----------------------------------------------------------
def test_short_cells_and_blocks_do_not_change_the_numbered_lines():
    body = [("Portlar", 50, 40), ("25", 50, 70), ("--", 50, 100), ("x" * 300, 50, 130), ("TCP kullanır", 50, 160)]
    page = parse_bbox_layout(xml(body[:3], body[3:]))
    assert [(l.text, l.x0, l.y0) for l in page.lines] == [("Portlar", 50.0, 40.0), ("TCP kullanır", 50.0, 160.0)]
    text, index = numbered_prompt([("A · s.1", page)])
    assert text == "PAGE 1 (A · s.1):\n1. Portlar\n2. TCP kullanır" and index == [(0, 0), (0, 1)]
    assert [l.text for l in page.all_lines] == ["Portlar", "25", "--", "x" * 300, "TCP kullanır"]
    assert [l.block for l in page.all_lines] == [1, 1, 1, 2, 2]


def test_the_45_line_cap_of_the_prompt_stays_and_the_region_still_sees_every_line():
    page = parse_bbox_layout(xml([(f"Satır numarası {i}", 50, 10 * i) for i in range(50)]))
    assert len(page.lines) == 45 and len(page.all_lines) == 50


# ---- the picture --------------------------------------------------------------------------------
def marked_page() -> PageLines:
    return PageLines(600, 800, (PageLine("alpha line", 50, 50, 500, 66),))


def test_every_box_is_a_frame_without_a_fill():
    r, page = render.Renderer(), marked_page()
    white = Image.new("RGB", (794, 794), "white")        # as high as the area, so it is pasted unscaled
    view = render.PageView(0.0, 0.0, 1.0)
    boxes = [(50, 50, 500, 100), (50, 200, 500, 250)]
    ox, oy = (1920 - 794) // 2, 84
    given = r.page_scene(white, page, view, None, "D · s.1", boxes)
    by_line = r.page_scene(white, page, view, 0, "D · s.1")             # the line, padded by 5 px
    for scene, left in ((given, 50), (by_line, 45)):
        assert scene.getpixel((ox + left, oy + 58)) == r.c["accent"]      # left edge of the frame
        assert scene.getpixel((ox + 275, oy + 58)) == (255, 255, 255)     # inside: the page as it was
    assert given.getpixel((ox + 50, oy + 225)) == r.c["accent"]


def test_nothing_is_framed_on_a_picture_of_another_size():
    r, page = render.Renderer(), marked_page()
    white = Image.new("RGB", (600, 800), "white")
    off = render.PageView(0.0, 0.0, 1.0, aligned=False)
    assert r.page_scene(white, page, off, 0, "D · s.1", [(50, 50, 500, 100)]).tobytes() == r.page_scene(white, page, off, None, "D · s.1").tobytes()


def test_scale_check():
    page = PageLines(960, 540, ())
    assert render.scale_matches((1280, 720), page, 96) and render.scale_matches((1281, 721), page, 96)
    assert not render.scale_matches((720, 1280), page, 96)      # rotated


@pytest.mark.parametrize("probe, aligned", [((300, 400), True), ((400, 300), False)])
def test_a_rotated_page_is_shown_whole_and_uncropped(tmp_path, monkeypatch, probe, aligned):
    calls = []

    def fake(tool, pdf, page, dpi, dest, crop, timeout):
        calls.append(crop)
        Image.new("RGB", probe, "white").save(dest)

    monkeypatch.setattr(render, "_pdftoppm", fake)
    _, view = render.render_page_png(PDF, 1, marked_page(), tmp_path / "page0.png", "pdftoppm")
    assert view.aligned is aligned and bool(calls[1]) is aligned


def test_a_box_outside_the_text_crop_widens_it():
    page = PageLines(960, 540, (PageLine("Protokol adı", 100, 100, 300, 120),))
    assert render.including(page, [(110, 100, 200, 120)]) is page
    wide = render.including(page, [(800, 100, 830, 120)])
    assert render.content_box(wide)[2] >= 830


# --- two-column tables ---------------------------------------------------------------------------------

KEY_ROWS = [("Kaçış dizisi", "Açıklama"), ("\\n", "Yeni satır: imleci sonraki satırın başına taşır"),
            ("\\t", "Yatay sekme: imleci sonraki sekme durağına taşır"), ("\\a", "Uyarı: sistem zilini çaldırır"),
            ("\\\\", "Ters eğik çizgi karakterini yazdırır")]


def two_columns(rows, left=50, right=250) -> PageLines:
    return parse_bbox_layout(xml(*[[(row[0], left, 100 + 40 * r), (row[1], right, 100 + 40 * r)]
                                   for r, row in enumerate(rows)]))


def lines_of(page: PageLines):
    return page.all_lines or page.lines


def test_a_key_and_description_table_is_a_table():
    assert len(region.table_rows(lines_of(two_columns(KEY_ROWS)))) == 5


def test_a_sentence_mixing_two_rows_of_a_two_column_table_is_left_out():
    page = two_columns(KEY_ROWS)
    choice = find("Uyarı dizisi ters eğik çizgi karakterini yazdırır.", page)
    assert (choice.kind, choice.reason) == (region.DROP, region.TABLE_REGION_NOT_FOUND)


def test_a_right_sentence_of_a_two_column_table_gets_its_row():
    page = two_columns(KEY_ROWS)
    choice = find("Yatay sekme imleci sonraki sekme durağına taşır.", page)
    assert choice.kind == region.REGION
    y0 = choice.boxes[-1][1]
    assert 100 + 40 * 2 - 6 <= y0 <= 100 + 40 * 2 + 1      # the row of "\\t", not another


def test_a_headed_comparison_table_with_long_cells_is_a_table():
    rows = [("C", "C++"), ("Bellek yönetimini programcı elle yapar ve serbest bırakır", "Nesneler kurucu ve yıkıcı ile kaynağını kendisi bırakır"),
            ("Yapılar yalnızca veri alanlarını bir arada tutar", "Sınıflar veriyi ve işlemleri aynı çatı altında toplar"),
            ("Hata ayıklama için çoğunlukla çıktı komutları yazılır", "Özel durum mekanizması hataları çağıran koda taşır")]
    assert len(region.table_rows(lines_of(two_columns(rows)))) == 4


def test_two_text_columns_are_not_a_table():
    rows = [("Bilgisayar ağları katmanlı bir yapıda tasarlanır ve", "paketler her katmanda ek bilgi alarak ilerler ve"),
            ("her katman yalnızca altındaki katmanın sunduğu", "hedefe ulaşınca ters sırayla bu bilgiler tek tek"),
            ("hizmetleri kullanarak kendi görevini yerine getirir", "çıkarılır, veri uygulamaya bozulmadan teslim edilir")]
    page = two_columns(rows)
    assert region.table_rows(lines_of(page)) == []
    choice = find("Bu cümle sayfada hiç geçmeyen bir konuyu anlatır.", page, 0)
    assert choice.kind in (region.FULL_PAGE, region.REGION) and choice.kind != region.DROP


def test_two_rows_of_two_cells_are_not_a_table():
    assert region.table_rows(lines_of(two_columns(KEY_ROWS[:2]))) == []


def test_misaligned_left_cells_are_not_a_table():
    page = parse_bbox_layout(xml(*[[(row[0], 50 + 30 * r, 100 + 40 * r), (row[1], 250, 100 + 40 * r)]
                                   for r, row in enumerate(KEY_ROWS[:4])]))
    assert region.table_rows(lines_of(page)) == []
