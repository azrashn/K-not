"""A Word file uploaded as course material is read into text segments."""
import base64
import io
import zipfile


from knot_rag.exam_text import _docx
from knot_rag.unified import extract_file

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def test_word_text_becomes_text_segments():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml",
                         f'<w:document xmlns:w="{W}"><w:body><w:p><w:r><w:t>UDP bağlantısızdır.</w:t></w:r></w:p></w:body></w:document>')
    text = _docx(buffer.getvalue())
    segments = extract_file("TXT", text.encode("utf-8"))
    assert "UDP" in str(segments)
