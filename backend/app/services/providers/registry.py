"""Model registry: allowlist of embeddings and LLMs. Nothing is loaded/called at import."""
import threading
from dataclasses import dataclass
from typing import Dict, Literal

from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel

from ...core.config import settings


class UnknownModelError(ValueError):
    pass


class ModelNotConfiguredError(RuntimeError):
    pass


@dataclass(frozen=True)
class ModelSpec:
    key: str
    kind: Literal["embedding", "llm"]
    runtime: Literal["api", "local"]
    model_id: str
    dimension: int | None = None
    label: str = ""


EMBEDDINGS: Dict[str, ModelSpec] = {
    "ada-002": ModelSpec("ada-002", "embedding", "api", settings.ada002_model_id, 1536, "OpenAI ada-002"),
    "bge-m3": ModelSpec("bge-m3", "embedding", "api", settings.bgem3_model_id, 1024, "BGE-M3"),
    "phobert": ModelSpec("phobert", "embedding", "local", settings.phobert_model_id, 768, "PhoBERT (SimCSE)"),
}

LLMS: Dict[str, ModelSpec] = {
    "llama3": ModelSpec("llama3", "llm", "api", settings.llama3_model_id, None, "Llama 3.1 8B"),
    "mistral": ModelSpec("mistral", "llm", "api", settings.mistral_model_id, None, "Ministral 8B"),
    "gemini": ModelSpec("gemini", "llm", "api", settings.gemini_model_id, None, "Gemini Flash"),
}

_cache: Dict[str, object] = {}
_lock = threading.Lock()


def is_configured(spec: ModelSpec) -> bool:
    if spec.runtime == "local":
        return True
    return bool(settings.openrouter_api_key)


def _lookup(table: Dict[str, ModelSpec], key: str) -> ModelSpec:
    if key not in table:
        raise UnknownModelError(f"Unknown model key: {key!r}")
    return table[key]


def _require_key() -> None:
    if not settings.openrouter_api_key:
        raise ModelNotConfiguredError("OPENROUTER_API_KEY is not configured")


def _api_embeddings(model_id: str) -> Embeddings:
    _require_key()
    from langchain_openai import OpenAIEmbeddings

    return OpenAIEmbeddings(
        model=model_id,
        base_url=settings.openrouter_base_url,
        api_key=settings.openrouter_api_key,
        check_embedding_ctx_length=False,
    )


def _chat(model_id: str, **extra) -> BaseChatModel:
    _require_key()
    from langchain_openai import ChatOpenAI

    return ChatOpenAI(
        model=model_id,
        base_url=settings.openrouter_base_url,
        api_key=settings.openrouter_api_key,
        temperature=0,
        max_tokens=settings.llm_max_tokens,
        timeout=60,
        max_retries=2,
        **extra,
    )


def get_embedding(key: str) -> Embeddings:
    spec = _lookup(EMBEDDINGS, key)
    with _lock:
        cache_key = f"emb:{key}"
        if cache_key not in _cache:
            if spec.runtime == "local":
                from .phobert import PhoBERTEmbeddings

                _cache[cache_key] = PhoBERTEmbeddings(spec.model_id)
            else:
                _cache[cache_key] = _api_embeddings(spec.model_id)
        return _cache[cache_key]


def get_llm(key: str) -> BaseChatModel:
    spec = _lookup(LLMS, key)
    with _lock:
        cache_key = f"llm:{key}"
        if cache_key not in _cache:
            extra = {}
            if key == "gemini":
                extra["extra_body"] = {"reasoning": {"effort": "low"}}
            _cache[cache_key] = _chat(spec.model_id, **extra)
        return _cache[cache_key]


def get_judge_llm() -> BaseChatModel:
    with _lock:
        if "judge:llm" not in _cache:
            _cache["judge:llm"] = _chat(settings.judge_llm_model)
        return _cache["judge:llm"]


def get_judge_embeddings() -> Embeddings:
    with _lock:
        if "judge:emb" not in _cache:
            _cache["judge:emb"] = _api_embeddings(settings.judge_embedding_model)
        return _cache["judge:emb"]
