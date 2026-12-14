import pytest

from app.services.providers.registry import (
    UnknownModelError, ModelNotConfiguredError, get_llm, get_embedding,
)


def test_models_endpoint_lists_allowlist(client):
    body = client.get("/api/v1/models").json()
    assert [m["key"] for m in body["embeddings"]] == ["ada-002", "bge-m3", "phobert"]
    assert [m["key"] for m in body["llms"]] == ["llama3", "mistral", "gemini"]
    assert body["defaults"]["top_k"] == 5


def test_api_models_unconfigured_without_key(client):
    body = client.get("/api/v1/models").json()
    assert {m["key"]: m["configured"] for m in body["llms"]} == {
        "llama3": False, "mistral": False, "gemini": False}
    emb = {m["key"]: m["configured"] for m in body["embeddings"]}
    assert emb == {"ada-002": False, "bge-m3": False, "phobert": True}


def test_unknown_model_rejected():
    with pytest.raises(UnknownModelError):
        get_llm("gpt-x")
    with pytest.raises(UnknownModelError):
        get_embedding("nope")


def test_api_model_without_key_raises():
    with pytest.raises(ModelNotConfiguredError):
        get_llm("llama3")


def test_phobert_is_lazy():
    emb = get_embedding("phobert")
    assert emb._model is None


def test_fake_models_fixture(fake_models):
    from app.services.providers import registry
    assert len(registry.get_embedding("bge-m3").embed_query("x")) == 6
    assert registry.get_llm("gemini").invoke("hi").content
