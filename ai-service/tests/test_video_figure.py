import base64
import io

from PIL import Image, ImageDraw

from knot_rag.lesson_video import figure
from knot_rag.generation.providers.base import ProviderTruncatedError
from knot_rag.lesson_video.script import plain


def picture() -> str:
    buffer = io.BytesIO()
    Image.new("RGB", (900, 400), "white").save(buffer, "JPEG")
    return base64.b64encode(buffer.getvalue()).decode()


def test_each_sentence_marks_its_part_and_the_whole_picture_has_no_mark():
    seen = []
    got = figure.explain(
        picture(), "grafiği anlat", "", "tr",
        see=lambda image: seen.append(image.size) or '[{"label": "red line", "bbox_2d": [10, 20, 300, 200]}]',
        write=lambda text: '[{"part": 0, "say": "Grafik bir eğriyi gösteriyor."}, {"part": 1, "say": "Kırmızı çizgi teğettir."}]')
    assert seen[0][0] % 28 == 0 and seen[0][1] % 28 == 0
    assert [(box, colour) for _, box, colour in got.beats] == [(None, ""), ((10, 20, 300, 200), "red")]


def test_a_coloured_line_is_marked_by_its_own_ink():
    image = Image.new("RGB", (200, 100), "white")
    ImageDraw.Draw(image).line((0, 0, 199, 99), fill=(220, 40, 30), width=4)
    assert figure.ink(image, "red") is not None and figure.ink(image, "green") is None


def test_no_parts_or_a_broken_picture_falls_back_to_the_page_video():
    assert figure.explain("not-base64!", "q", "", "tr") is None
    assert figure.explain(picture(), "q", "", "tr", see=lambda image: "NONE", write=lambda text: "") is None


def test_nameless_strokes_are_not_narrated_one_by_one():
    asked = []
    got = figure.explain(
        picture(), "grafiği anlat", "", "tr",
        see=lambda image: '[{"label": "black line", "bbox_2d": [10, 20, 300, 200]}]',
        write=lambda text: asked.append(text) or '[{"part": 1, "say": "Bu grafik mutlak değer fonksiyonudur."}]')
    assert "black line" not in asked[0] and got.beats[0][1] is None


def test_coloured_lines_are_still_explained_when_the_vision_model_fails():
    image = Image.new("RGB", (900, 400), "white")
    ImageDraw.Draw(image).line((0, 0, 899, 399), fill=(220, 40, 30), width=6)
    buffer = io.BytesIO()
    image.save(buffer, "PNG")

    def broken(_):
        raise ProviderTruncatedError("provider output truncated")

    got = figure.explain(base64.b64encode(buffer.getvalue()).decode(), "q", "", "tr", see=broken,
                         write=lambda text: '[{"part": 1, "say": "Kırmızı çizgi teğet doğrusudur."}]')
    assert got.beats[0][2] == "red"


def test_tex_is_written_plainly():
    assert plain(r"f'(a)=\lim_{x→a}\frac{f(x)-f(a)}{x-a}") == "f'(a)=lim (x→a) (f(x)-f(a))/(x-a)"
