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
