import pytest

from app.models.document import Document, DocumentIndex
from app.services import indexing
from app.services.document_processor import chunk_document, parse_file
from app.services.indexing import index_document
from app.services.vector_store import vector_store_service, collection_name

TEXT = (
    "Học phí năm học 2026 được tính theo tín chỉ. Sinh viên đóng học phí vào đầu mỗi học kỳ.\n\n"
    "Quy chế đào tạo quy định điều kiện tốt nghiệp và xét học bổng cho sinh viên. " * 12
)
KEYS = ("ada-002", "bge-m3", "phobert")


def _wipe_chroma():
    client = vector_store_service.client
    for c in list(client.list_collections()):
        name = c if isinstance(c, str) else c.name
        client.delete_collection(name)


@pytest.fixture()
def uploaded_txt(db, tmp_path):
    _wipe_chroma()
    path = tmp_path / "doc.txt"
    path.write_text(TEXT, encoding="utf-8")
    d = Document(
        filename="doc.txt", original_filename="doc.txt", file_path=str(path),
        file_size=path.stat().st_size, file_type=".txt", mime_type="text/plain",
    )
    db.add(d)
    db.commit()
    db.refresh(d)
    yield d
    _wipe_chroma()


@pytest.fixture()
def all_configured(monkeypatch):
    """Pretend an OpenRouter key exists so every embedding counts as configured."""
    from app.services.providers import registry

    monkeypatch.setattr(registry, "is_configured", lambda spec: True)


def test_each_embedding_gets_own_collection(all_configured, db, fake_models, uploaded_txt):
    index_document(db, uploaded_txt.id)
    rows = db.query(DocumentIndex).all()
    assert len({i.collection_name for i in rows}) == 3
    assert all(i.collection_name.startswith("rs_default_") for i in rows)
    assert all(i.status == "ready" and i.chunk_count > 0 for i in rows)
    assert rows[0].collection_name == collection_name("default", rows[0].embedding_key)


def test_search_uses_matching_index(all_configured, db, fake_models, uploaded_txt):
    index_document(db, uploaded_txt.id)
    hits = vector_store_service.search("default", "phobert", "học phí", k=5)
    assert 0 < len(hits) <= 5
    assert isinstance(hits[0][0].metadata["document_id"], int)


def test_identical_text_scores_near_one(all_configured, db, fake_models, uploaded_txt):
    index_document(db, uploaded_txt.id)
    first = chunk_document(
        parse_file(uploaded_txt.file_path, "txt"), document_id=uploaded_txt.id,
        filename="x", file_type="txt", content_hash="h",
    )[0].page_content
    doc, score = vector_store_service.search("default", "bge-m3", first, k=1)[0]
    assert score > 0.99


def test_delete_removes_from_all_indexes(all_configured, client, db, fake_models, uploaded_txt):
    index_document(db, uploaded_txt.id)
    assert all(vector_store_service.count("default", k) > 0 for k in KEYS)
    r = client.delete(f"/api/v1/documents/{uploaded_txt.id}")
    assert r.status_code == 200
    assert all(vector_store_service.count("default", k) == 0 for k in KEYS)


def test_document_deleted_mid_index_leaves_no_vectors(all_configured, db, fake_models, uploaded_txt, monkeypatch):
    real_add = vector_store_service.add_chunks
    doc_id = uploaded_txt.id

    def add_then_delete(corpus, key, chunks):
        n = real_add(corpus, key, chunks)
        db.query(DocumentIndex).filter_by(document_id=doc_id).delete()
        db.query(Document).filter_by(id=doc_id).delete()
        db.commit()
        return n

    monkeypatch.setattr(vector_store_service, "add_chunks", add_then_delete)
    index_document(db, doc_id)
    assert all(vector_store_service.count("default", k) == 0 for k in KEYS)
    assert db.query(DocumentIndex).count() == 0


def test_failed_embedding_marks_index_failed(all_configured, db, fake_models, uploaded_txt, monkeypatch):
    from app.services.providers import registry

    orig = registry.get_embedding

    def boom(key):
        if key == "phobert":
            raise RuntimeError("boom")
        return orig(key)

    monkeypatch.setattr(registry, "get_embedding", boom)
    index_document(db, uploaded_txt.id)
    row = db.query(DocumentIndex).filter_by(embedding_key="phobert").one()
    assert row.status == "failed" and "boom" in row.error
    assert db.query(DocumentIndex).filter_by(embedding_key="ada-002").one().status == "ready"


def test_only_configured_embeddings_indexed(db, uploaded_txt, fake_models):
    # no OPENROUTER key in tests -> only the local phobert embedding is configured
    index_document(db, uploaded_txt.id)
    # fake_models patches factories only; configuration check is real
    from app.services.providers import registry
    expected = {k for k, s in registry.EMBEDDINGS.items() if registry.is_configured(s)}
    assert {i.embedding_key for i in db.query(DocumentIndex).all()} == expected == {"phobert"}


def test_empty_document_marks_failed(db, tmp_path, fake_models):
    p = tmp_path / "empty.txt"
    p.write_text("   \n", encoding="utf-8")
    d = Document(filename="e.txt", original_filename="e.txt", file_path=str(p), file_size=4, file_type=".txt")
    db.add(d)
    db.commit()
    index_document(db, d.id)
    db.refresh(d)
    assert d.processing_status == "failed" and d.error_message


def test_list_includes_indexes_and_filters_corpus(client, db, fake_models, uploaded_txt, tmp_path):
    index_document(db, uploaded_txt.id)
    bench = Document(filename="b.txt", original_filename="b.txt", file_path="x", file_size=1,
                     file_type=".txt", corpus="bench")
    db.add(bench)
    db.commit()
    body = client.get("/api/v1/documents/list").json()
    assert body["total"] == 1
    idx = body["documents"][0]["indexes"]
    assert {i["embedding_key"] for i in idx} == {"phobert"}
    assert set(idx[0]) == {"embedding_key", "status", "chunk_count", "error"}
