"""
Vector store: one Chroma collection per (corpus, embedding, chunk-config).

All methods are synchronous (Chroma + embedding calls block). Call them from
async code through ``asyncio.to_thread``.
"""
import asyncio
import logging
from typing import Any, Dict, List, Optional, Tuple

import chromadb
from langchain_chroma import Chroma
from langchain_core.documents import Document

from ..core.config import settings
from . import document_processor as _dp
from .providers import registry

logger = logging.getLogger(__name__)

COLLECTION_PREFIX = "rs_"


def collection_name(corpus: str, embedding_key: str) -> str:
    return f"rs_{corpus}_{embedding_key.replace('-', '')}_{_dp.chunk_config_hash()}"


class VectorStoreService:
    def __init__(self):
        self._client = None

    @property
    def client(self):
        if self._client is None:
            self._client = chromadb.PersistentClient(path=settings.chroma_persist_directory)
            logger.info("Chroma client initialized at %s", settings.chroma_persist_directory)
        return self._client

    # -- helpers -----------------------------------------------------------
    def _store(self, corpus: str, embedding_key: str) -> Chroma:
        spec = registry.EMBEDDINGS[embedding_key]
        return Chroma(
            client=self.client,
            collection_name=collection_name(corpus, embedding_key),
            embedding_function=registry.get_embedding(embedding_key),
            collection_metadata={
                "hnsw:space": "cosine",
                "embedding_model": spec.model_id,
                "dimension": spec.dimension or 0,
            },
        )

    def _existing(self, name: str):
        try:
            return self.client.get_collection(name)
        except Exception:
            return None

    def _rs_collection_names(self) -> List[str]:
        names = []
        for c in self.client.list_collections():
            n = c if isinstance(c, str) else c.name
            if n.startswith(COLLECTION_PREFIX):
                names.append(n)
        return names

    # -- write -------------------------------------------------------------
    def add_chunks(self, corpus: str, embedding_key: str, chunks: List[Document]) -> int:
        if not chunks:
            return 0
        store = self._store(corpus, embedding_key)
        store.add_documents(chunks, ids=[c.metadata["chunk_id"] for c in chunks])
        return len(chunks)

    def delete_document_from(self, corpus: str, embedding_key: str, document_id: int) -> None:
        col = self._existing(collection_name(corpus, embedding_key))
        if col is not None:
            col.delete(where={"document_id": int(document_id)})

    def delete_document(self, document_id: int) -> int:
        """Delete the document's vectors from every rs_* collection. Returns number removed."""
        removed = 0
        for name in self._rs_collection_names():
            col = self._existing(name)
            if col is None:
                continue
            before = col.count()
            col.delete(where={"document_id": int(document_id)})
            removed += before - col.count()
        return removed

    # -- read --------------------------------------------------------------
    def search(
        self,
        corpus: str,
        embedding_key: str,
        query: str,
        k: int,
        document_ids: Optional[List[int]] = None,
    ) -> List[Tuple[Document, float]]:
        """Top-k by cosine similarity (score = 1 - cosine distance). No threshold."""
        if self.count(corpus, embedding_key) == 0:
            return []
        flt = {"document_id": {"$in": [int(i) for i in document_ids]}} if document_ids else None
        store = self._store(corpus, embedding_key)
        results = store.similarity_search_with_score(query, k=k, filter=flt)
        return [(doc, 1.0 - float(dist)) for doc, dist in results]

    def count(self, corpus: str, embedding_key: str) -> int:
        col = self._existing(collection_name(corpus, embedding_key))
        return col.count() if col is not None else 0

    def stats(self) -> Dict[str, Any]:
        cols = {}
        for name in self._rs_collection_names():
            col = self._existing(name)
            if col is not None:
                cols[name] = col.count()
        return {"collections": cols, "persist_directory": settings.chroma_persist_directory}

    def health_check(self) -> bool:
        try:
            self.client.heartbeat()
            return True
        except Exception as e:
            logger.error("Vector store health check failed: %s", e)
            return False

    # -- legacy shim (chat path; Task 5 replaces it with RagService.answer) -
    async def get_relevant_context(
        self, query: str, max_chunks: int = 5, document_ids: Optional[List[int]] = None
    ) -> Dict[str, Any]:
        key = next(
            (k for k, s in registry.EMBEDDINGS.items() if registry.is_configured(s)), "phobert"
        )
        hits = await asyncio.to_thread(self.search, "default", key, query, max_chunks, document_ids)
        chunks = [d.page_content for d, _ in hits]
        scores = [s for _, s in hits]
        return {
            "context_chunks": chunks,
            "source_documents": [
                {
                    "document_id": d.metadata.get("document_id"),
                    "filename": d.metadata.get("filename"),
                    "chunk_id": d.metadata.get("chunk_id"),
                    "chunk_index": d.metadata.get("chunk_index"),
                    "relevance_score": s,
                    "content_snippet": d.page_content[:200],
                }
                for d, s in hits
            ],
            "total_chunks": len(chunks),
            "average_score": sum(scores) / len(scores) if scores else 0.0,
            "query": query,
        }


vector_store_service = VectorStoreService()
