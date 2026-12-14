"""Model allowlist endpoint."""
from fastapi import APIRouter

from ...core.config import settings
from ...services.providers.registry import EMBEDDINGS, LLMS, ModelSpec, is_configured

router = APIRouter(prefix="/models", tags=["models"])


def _describe(spec: ModelSpec) -> dict:
    return {
        "key": spec.key,
        "model_id": spec.model_id,
        "dimension": spec.dimension,
        "runtime": spec.runtime,
        "label": spec.label,
        "configured": is_configured(spec),
    }


@router.get("")
async def list_models():
    return {
        "embeddings": [_describe(s) for s in EMBEDDINGS.values()],
        "llms": [_describe(s) for s in LLMS.values()],
        "defaults": {
            "embedding": settings.default_embedding,
            "llm": settings.default_llm,
            "top_k": settings.default_top_k,
            "chunk_size": settings.chunk_size,
            "chunk_overlap": settings.chunk_overlap,
        },
    }
