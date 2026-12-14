import json
from pathlib import Path

import pytest

from app.models.document import Document
from app.services import prompts
from app.services.indexing import index_document
from app.services.providers import registry
from app.services.rag_service import GenerationError, answer
from app.services.vector_store import vector_store_service

PDF = Path(__file__).parent / "data" / "sample_vi_3pages.pdf"


def _wipe_chroma():
    client = vector_store_service.client
    for c in list(client.list_collections()):
        client.delete_collection(c if isinstance(c, str) else c.name)


@pytest.fixture()
def all_configured(monkeypatch):
    monkeypatch.setattr(registry, "is_configured", lambda spec: True)


@pytest.fixture()
def indexed_pdf(all_configured, db, fake_models):
    _wipe_chroma()
    d = Document(
        filename="sample.pdf", original_filename="sample.pdf", file_path=str(PDF),
        file_size=PDF.stat().st_size, file_type=".pdf", mime_type="application/pdf",
    )
    db.add(d)
    db.commit()
    db.refresh(d)
    index_document(db, d.id)
    yield d
    _wipe_chroma()


def test_citations_only_reference_retrieved_chunks(db, fake_models, indexed_pdf):
    r = answer("Học phí là bao nhiêu?", "bge-m3", "gemini", top_k=3)
    # the sample PDF has a blank page, so only 2 chunks exist
    assert [s.n for s in r.sources] == [1, 2]
    assert all(s.page is not None for s in r.sources)
    assert r.contexts and len(r.contexts) == len(r.sources)
    assert r.generated is True and r.total_ms >= r.generation_ms
    assert r.llm_model_id == registry.LLMS["gemini"].model_id


def test_no_index_no_llm_call(db, fake_models):
    _wipe_chroma()
    fake_models["llm"].responses = ["KHÔNG ĐƯỢC GỌI"]
    r = answer("Câu hỏi?", "ada-002", "llama3")
    assert r.generated is False and "Chưa có tài liệu" in r.answer and "ada-002" in r.answer
    assert r.sources == []


def test_empty_llm_output_raises(db, fake_models, indexed_pdf):
    fake_models["llm"].responses = ["   "]
    with pytest.raises(GenerationError):
        answer("x", "bge-m3", "gemini")


def test_provider_error_becomes_generation_error(db, fake_models, indexed_pdf, monkeypatch):
    class Boom:
        def invoke(self, *a, **k):
            raise RuntimeError("503 upstream")

    monkeypatch.setattr(registry, "get_llm", lambda key: Boom())
    with pytest.raises(GenerationError) as e:
        answer("x", "bge-m3", "mistral")
    assert "mistral" in str(e.value)


def test_refusal_passes_through_unchanged(db, fake_models, indexed_pdf):
    fake_models["llm"].responses = [prompts.REFUSAL_TEXT]
    r = answer("Thủ đô nước Pháp?", "bge-m3", "llama3")
    assert r.answer == prompts.REFUSAL_TEXT and r.generated is True


def test_history_is_trimmed_and_prompt_has_context(db, fake_models, indexed_pdf, monkeypatch):
    seen = {}
    llm = fake_models["llm"]

    class Spy:
        def invoke(self, messages, *a, **k):
            seen["m"] = messages
            return llm.invoke(messages, *a, **k)

    monkeypatch.setattr(registry, "get_llm", lambda key: Spy())
    hist = [{"role": "user" if i % 2 == 0 else "assistant", "content": f"h{i}"} for i in range(14)]
    answer("hỏi", "bge-m3", "gemini", top_k=2, history=hist)
    msgs = seen["m"]
    assert msgs[0].content == prompts.SYSTEM_PROMPT
    assert len(msgs) == 1 + 10 + 1
    assert "[1] sample.pdf — trang" in msgs[-1].content


def test_format_context_labels():
    from app.services.rag_service import Source

    base = dict(document_id=1, filename="a.docx", chunk_id="c", score=0.5, snippet="")
    s = [
        Source(n=1, chunk_index=0, page=3, **base),
        Source(n=2, chunk_index=1, paragraph_start=4, paragraph_end=6, **base),
        Source(n=3, chunk_index=2, **base),
    ]
    out = prompts.format_context(s, ["x", "y", "z"])
    assert "[1] a.docx — trang 3\nx" in out
    assert "[2] a.docx — đoạn 4–6\ny" in out
    assert "[3] a.docx — chunk 2\nz" in out


def test_chat_rejects_unknown_model(client):
    r = client.post("/api/v1/chat/send", json={"message": "hi", "llm_model": "gpt-x"})
    assert r.status_code == 422


def test_chat_rejects_unconfigured_model(client, db):
    r = client.post("/api/v1/chat/send", json={"message": "hi", "llm_model": "mistral", "embedding_model": "phobert"})
    assert r.status_code == 400 and "mistral" in r.json()["detail"]


def test_chat_returns_models_and_latency(client, db, fake_models, indexed_pdf):
    body = client.post("/api/v1/chat/send", json={
        "message": "Học phí?", "embedding_model": "bge-m3", "llm_model": "mistral", "top_k": 2,
    }).json()
    m = body["message"]
    assert m["embedding_model"] == registry.EMBEDDINGS["bge-m3"].model_id
    assert m["model_used"] == registry.LLMS["mistral"].model_id
    assert len(m["sources_used"]) == 2 and m["sources_used"][0]["n"] == 1
    assert set(m["latency"]) == {"retrieval_ms", "generation_ms", "total_ms"}
    assert m["processing_time"].endswith("ms")
    # history endpoint re-parses the stored message
    cid = body["conversation"]["id"]
    h = client.get(f"/api/v1/chat/conversations/{cid}/history").json()
    assert h["messages"][-1]["sources_used"][0]["filename"] == "sample.pdf"


def test_chat_generation_error_is_502_not_empty_bubble(client, db, fake_models, indexed_pdf):
    fake_models["llm"].responses = [""]
    r = client.post("/api/v1/chat/send", json={"message": "x", "embedding_model": "bge-m3", "llm_model": "gemini"})
    assert r.status_code == 502
    assert "gemini" in r.json()["detail"]


def test_websocket_contract(client, db, fake_models, indexed_pdf):
    with client.websocket_connect("/api/v1/chat/ws/sess-1") as ws:
        ws.send_text(json.dumps({
            "type": "chat_message", "message": "Học phí?",
            "embedding_model": "bge-m3", "llm_model": "llama3", "top_k": 2,
        }))
        msgs = []
        while True:
            m = json.loads(ws.receive_text())
            msgs.append(m)
            if m.get("type") == "typing" and m["status"] == "stopped":
                break
    resp = next(m for m in msgs if m["type"] == "chat_response")
    assert len(resp["message"]["sources_used"]) == 2
    assert resp["message"]["model_used"] and resp["message"]["embedding_model"]
    assert "total_ms" in resp["message"]["latency"]
    assert resp["processing_info"]["processing_time"].endswith("ms")


def test_websocket_error_shape(client, db, fake_models, indexed_pdf):
    fake_models["llm"].responses = [" "]
    with client.websocket_connect("/api/v1/chat/ws/sess-2") as ws:
        ws.send_text(json.dumps({"type": "chat_message", "message": "x", "embedding_model": "bge-m3", "llm_model": "gemini"}))
        first = json.loads(ws.receive_text())
        assert first["type"] == "typing"
        err = json.loads(ws.receive_text())
    assert err["type"] == "error" and "gemini" in err["message"]


def test_detailed_health_never_calls_llm(client, db, monkeypatch):
    def boom(*a, **k):
        raise AssertionError("LLM must not be called")

    monkeypatch.setattr(registry, "get_llm", boom)
    monkeypatch.setattr(registry, "get_judge_llm", boom)
    r = client.get("/api/v1/health/detailed")
    assert r.status_code == 200
    comps = r.json()["components"]
    assert comps["database"] == "healthy" and comps["vector_store"] == "healthy"
    assert "models" in comps


def test_answer_filters_by_document_ids(db, fake_models, all_configured, tmp_path):
    _wipe_chroma()
    f1 = tmp_path / "doc_a.txt"
    f2 = tmp_path / "doc_b.txt"
    f1.write_text("Quy định học phí ngành Công nghệ thông tin là 15 triệu đồng mỗi học kỳ.", encoding="utf-8")
    f2.write_text("Quy định học phí ngành Ngôn ngữ Anh là 12 triệu đồng mỗi học kỳ.", encoding="utf-8")

    d1 = Document(
        filename="doc_a.txt", original_filename="doc_a.txt", file_path=str(f1),
        file_size=f1.stat().st_size, file_type=".txt", mime_type="text/plain",
    )
    d2 = Document(
        filename="doc_b.txt", original_filename="doc_b.txt", file_path=str(f2),
        file_size=f2.stat().st_size, file_type=".txt", mime_type="text/plain",
    )
    db.add_all([d1, d2])
    db.commit()
    db.refresh(d1)
    db.refresh(d2)
    index_document(db, d1.id)
    index_document(db, d2.id)

    try:
        r_only_b = answer("Học phí là bao nhiêu?", "bge-m3", "gemini", top_k=5, document_ids=[d2.id])
        assert len(r_only_b.sources) == 1
        assert r_only_b.sources[0].document_id == d2.id
        assert r_only_b.sources[0].filename == "doc_b.txt"

        r_all = answer("Học phí là bao nhiêu?", "bge-m3", "gemini", top_k=5)
        assert {s.document_id for s in r_all.sources} == {d1.id, d2.id}
    finally:
        _wipe_chroma()


def test_chat_endpoint_filters_by_document_ids(client, db, fake_models, all_configured, tmp_path):
    _wipe_chroma()
    f1 = tmp_path / "alpha.txt"
    f2 = tmp_path / "beta.txt"
    f1.write_text("Tài liệu Alpha nói về quy chế thi cử.", encoding="utf-8")
    f2.write_text("Tài liệu Beta nói về quy chế học bổng.", encoding="utf-8")

    d1 = Document(
        filename="alpha.txt", original_filename="alpha.txt", file_path=str(f1),
        file_size=f1.stat().st_size, file_type=".txt", mime_type="text/plain",
    )
    d2 = Document(
        filename="beta.txt", original_filename="beta.txt", file_path=str(f2),
        file_size=f2.stat().st_size, file_type=".txt", mime_type="text/plain",
    )
    db.add_all([d1, d2])
    db.commit()
    db.refresh(d1)
    db.refresh(d2)
    index_document(db, d1.id)
    index_document(db, d2.id)

    try:
        resp = client.post("/api/v1/chat/send", json={
            "message": "Quy chế là gì?",
            "embedding_model": "bge-m3",
            "llm_model": "gemini",
            "top_k": 5,
            "document_ids": [d1.id],
        })
        assert resp.status_code == 200
        sources = resp.json()["message"]["sources_used"]
        assert len(sources) == 1
        assert sources[0]["document_id"] == d1.id
    finally:
        _wipe_chroma()
