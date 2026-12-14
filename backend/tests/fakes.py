"""Test doubles. Never used outside backend/tests."""
import hashlib
import math
from typing import List

import pytest
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.fake_chat_models import FakeListChatModel


class FakeEmbeddings(Embeddings):
    def __init__(self, dim: int):
        self.dim = dim

    def _vec(self, text: str) -> List[float]:
        raw = []
        counter = 0
        while len(raw) < self.dim:
            digest = hashlib.sha256(f"{counter}:{text}".encode("utf-8")).digest()
            raw.extend((b / 255.0) - 0.5 for b in digest)
            counter += 1
        raw = raw[: self.dim]
        norm = math.sqrt(sum(x * x for x in raw)) or 1.0
        return [x / norm for x in raw]

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        return [self._vec(t) for t in texts]

    def embed_query(self, text: str) -> List[float]:
        return self._vec(text)


class FakeLLM(FakeListChatModel):
    def __init__(self, responses: List[str]):
        super().__init__(responses=responses)


FAKE_DIMS = {"ada-002": 8, "bge-m3": 6, "phobert": 4}


@pytest.fixture()
def fake_models(monkeypatch):
    from app.services.providers import registry

    embeddings = {k: FakeEmbeddings(d) for k, d in FAKE_DIMS.items()}
    llm = FakeLLM(["Câu trả lời giả."])

    def _emb(key):
        if key not in embeddings:
            raise registry.UnknownModelError(key)
        return embeddings[key]

    def _llm(key):
        if key not in registry.LLMS:
            raise registry.UnknownModelError(key)
        return llm

    monkeypatch.setattr(registry, "get_embedding", _emb)
    monkeypatch.setattr(registry, "get_llm", _llm)
    return {"embeddings": embeddings, "llm": llm}


class FakeScorer:
    """Same ``ascore`` signature as RagasScorer; fixed scores, optional error string."""

    METRICS = ("faithfulness", "answer_relevancy", "context_precision", "context_recall")

    def __init__(self, scores=None, error=None):
        self.scores = {m: 0.8 for m in self.METRICS}
        self.scores.update(scores or {})
        self.error = error
        self.calls = 0

    async def ascore(self, user_input, response, contexts, reference):
        self.calls += 1
        return dict(self.scores), self.error


class FakeFailingLLM(FakeLLM):
    def _call(self, *args, **kwargs):
        raise RuntimeError("provider down")


@pytest.fixture()
def ds(tmp_path):
    import json

    path = tmp_path / "questions.json"
    path.write_text(json.dumps([
        {"id": "q01", "user_input": "Quy định học phí là gì?", "reference": "Học phí tính theo tín chỉ.",
         "reference_sources": [{"filename": "bench.txt"}], "category": "in_scope"},
        {"id": "q02", "user_input": "Thủ đô của Pháp?", "reference": "Không tìm thấy thông tin này trong tài liệu.",
         "reference_sources": [], "category": "out_of_scope"},
    ], ensure_ascii=False), encoding="utf-8")
    return str(path)


@pytest.fixture()
def bench_ready(db, fake_models, tmp_path, monkeypatch):
    from app.evaluation.corpus import ingest_corpus
    from app.services.providers import registry

    monkeypatch.setattr(registry, "is_configured", lambda spec: True)

    corpus = tmp_path / "corpus"
    corpus.mkdir()
    (corpus / "bench.txt").write_text(
        "Học phí được tính theo số tín chỉ sinh viên đăng ký trong học kỳ.\n\nSinh viên phải nộp học phí đúng hạn.",
        encoding="utf-8")
    ingest_corpus(db, str(corpus), ["ada-002", "bge-m3", "phobert"])
    return fake_models


@pytest.fixture()
def failing_llm(monkeypatch):
    from app.evaluation import runner
    from app.services.providers import registry

    llm = FakeFailingLLM(["x"])
    monkeypatch.setattr(registry, "get_llm", lambda key: llm)
    monkeypatch.setattr(runner, "RETRY_BACKOFF", (0, 0))
    return llm
