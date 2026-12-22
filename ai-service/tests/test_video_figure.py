import base64
import io

from PIL import Image

from knot_rag.lesson_video import figure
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
    assert [box for _, box in got.beats] == [None, (10, 20, 300, 200)]


def test_no_parts_or_a_broken_picture_falls_back_to_the_page_video():
    assert figure.explain("not-base64!", "q", "", "tr") is None
    assert figure.explain(picture(), "q", "", "tr", see=lambda image: "NONE", write=lambda text: "") is None


def test_tex_is_written_plainly():
    assert plain(r"f'(a)=\lim_{x→a}\frac{f(x)-f(a)}{x-a}") == "f'(a)=lim (x→a) (f(x)-f(a))/(x-a)"
