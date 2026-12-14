import unicodedata
from pathlib import Path

import pytest
from docx import Document as DocxDocument
from pypdf import PdfWriter

from app.services.document_processor import (
    SUPPORTED_TYPES,
    EmptyDocumentError,
    EncodingError,
    ParsedUnit,
    UnsupportedFileError,
    chunk_config_hash,
    chunk_document,
    file_sha256,
    normalize_text,
    parse_file,
)

DATA = Path(__file__).parent / "data"


@pytest.fixture()
def sample_pdf():
    return str(DATA / "sample_vi_3pages.pdf")  # page 2 is blank


@pytest.fixture()
def empty_pdf(tmp_path):
    w = PdfWriter()
    w.add_blank_page(width=200, height=200)
    w.add_blank_page(width=200, height=200)
    p = tmp_path / "empty.pdf"
    with open(p, "wb") as f:
        w.write(f)
    return str(p)


@pytest.fixture()
def sample_docx(tmp_path):
    d = DocxDocument()
    for i in range(1, 31):
        d.add_paragraph(f"Điều {i}. " + "Sinh viên phải tuân thủ quy chế đào tạo. " * 3)
        if i % 10 == 0:
            d.add_paragraph("")
    p = tmp_path / "a.docx"
    d.save(p)
    return str(p)


@pytest.fixture()
def long_txt(tmp_path):
    p = tmp_path / "l.txt"
    p.write_text("\n\n".join("Học phí được thu theo tín chỉ. " * 8 for _ in range(10)), encoding="utf-8")
    return str(p)


def test_pdf_pages_kept(sample_pdf):
    units = parse_file(sample_pdf, "pdf")
    assert [u.page for u in units] == [1, 3]
    assert "Quy chế đào tạo" in units[0].text and "Miễn giảm" in units[1].text


def test_pdf_all_empty_fails(empty_pdf):
    with pytest.raises(EmptyDocumentError):
        parse_file(empty_pdf, "pdf")


def test_pdf_chunks_have_page(sample_pdf):
    chunks = chunk_document(parse_file(sample_pdf, "pdf"), document_id=1, filename="s.pdf", file_type="pdf", content_hash="h")
    assert {c.metadata["page"] for c in chunks} == {1, 3}
    assert "paragraph_start" not in chunks[0].metadata
    assert [c.metadata["chunk_index"] for c in chunks] == list(range(len(chunks)))


def test_docx_chunks_have_paragraph_range(sample_docx):
    chunks = chunk_document(parse_file(sample_docx, "docx"), document_id=7, filename="a.docx", file_type="docx", content_hash="h")
    assert len(chunks) > 1
    assert all(c.metadata["paragraph_start"] <= c.metadata["paragraph_end"] for c in chunks)
    assert "page" not in chunks[0].metadata
    assert chunks[0].metadata["paragraph_start"] == 1
    assert max(c.metadata["paragraph_end"] for c in chunks) == 32  # 30 paragraphs + 2 blank ones before the last (blank ones are counted, not emitted)


def test_docx_empty_fails(tmp_path):
    p = tmp_path / "e.docx"
    DocxDocument().save(p)
    with pytest.raises(EmptyDocumentError):
        parse_file(str(p), "docx")


def test_txt_non_utf8_rejected(tmp_path):
    p = tmp_path / "x.txt"
    p.write_bytes(unicodedata.normalize("NFD", "Học phí").encode("cp1258"))
    with pytest.raises(EncodingError):
        parse_file(str(p), "txt")


def test_txt_bom_accepted(tmp_path):
    p = tmp_path / "b.txt"
    p.write_bytes(b"\xef\xbb\xbf" + "Học phí".encode("utf-8"))
    assert parse_file(str(p), "txt")[0].text == "Học phí"


def test_vietnamese_preserved_and_nfc(tmp_path):
    p = tmp_path / "v.txt"
    p.write_text(unicodedata.normalize("NFD", "Quy chế đào tạo"), encoding="utf-8")
    assert parse_file(str(p), "txt")[0].text == "Quy chế đào tạo"


def test_unsupported_and_empty_txt(tmp_path):
    p = tmp_path / "x.csv"
    p.write_text("a,b")
    with pytest.raises(UnsupportedFileError):
        parse_file(str(p), "csv")
    q = tmp_path / "e.txt"
    q.write_text("  \n ")
    with pytest.raises(EmptyDocumentError):
        parse_file(str(q), "txt")


def test_normalize_text():
    assert normalize_text("a   b\t c \n\nd  ") == "a b c\n\nd"


def test_chunk_size_and_ids(long_txt):
    chunks = chunk_document(parse_file(long_txt, "txt"), document_id=3, filename="l.txt", file_type="txt", content_hash="h")
    assert max(len(c.page_content) for c in chunks) <= 500
    assert [c.metadata["chunk_id"] for c in chunks[:2]] == ["3:0", "3:1"]
    assert isinstance(chunks[0].metadata["document_id"], int)
    assert all(v is not None for c in chunks for v in c.metadata.values())


def test_chunking_is_deterministic_and_hashes(long_txt):
    a = chunk_document(parse_file(long_txt, "txt"), document_id=3, filename="l.txt", file_type="txt", content_hash="h")
    b = chunk_document(parse_file(long_txt, "txt"), document_id=3, filename="l.txt", file_type="txt", content_hash="h")
    assert [c.page_content for c in a] == [c.page_content for c in b]
    assert len(chunk_config_hash()) == 8 and chunk_config_hash() == chunk_config_hash()
    assert len(file_sha256(long_txt)) == 64
    assert SUPPORTED_TYPES == ("pdf", "docx", "txt")
    assert ParsedUnit(text="x").page is None


def test_upload_rejects_doc_and_csv(client):
    r = client.post("/api/v1/documents/upload", files={"file": ("a.csv", b"x,y", "text/csv")})
    assert r.status_code == 400
    r = client.post("/api/v1/documents/upload", files={"file": ("a.doc", b"x", "application/msword")})
    assert r.status_code == 400
