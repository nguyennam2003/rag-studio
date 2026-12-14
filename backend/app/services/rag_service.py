"""
RAG (Retrieval-Augmented Generation) service that orchestrates document processing,
vector storage, and LLM response generation.
"""
import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

from sqlalchemy.orm import Session
from ..models.document import Document as DocumentModel
from ..models.chat import Conversation, Message
from ..schemas.document import DocumentUpdate, ProcessingStatus
from ..schemas.chat import MessageRole, MessageType

from .document_processor import document_processor
from .vector_store import vector_store_service
from .providers import registry
from .llm_service import llm_service
from . import prompts
from ..core.config import settings

logger = logging.getLogger(__name__)


MAX_HISTORY = 10
SNIPPET_CHARS = 200


@dataclass
class Source:
    n: int
    document_id: int
    filename: str
    chunk_id: str
    chunk_index: int
    score: float
    snippet: str
    page: Optional[int] = None
    paragraph_start: Optional[int] = None
    paragraph_end: Optional[int] = None


@dataclass
class AnswerResult:
    answer: str
    sources: List[Source]
    contexts: List[str]
    embedding_key: str
    embedding_model_id: str
    llm_key: str
    llm_model_id: str
    retrieval_ms: float
    generation_ms: float
    total_ms: float
    generated: bool
    tokens_used: Optional[int] = None


class GenerationError(RuntimeError):
    """The LLM (or the embedding call feeding it) failed or returned nothing usable."""


def _source_from(n: int, doc, score: float) -> Source:
    m = doc.metadata
    return Source(
        n=n,
        document_id=int(m.get("document_id")),
        filename=m.get("filename", ""),
        chunk_id=m.get("chunk_id", ""),
        chunk_index=int(m.get("chunk_index", 0)),
        score=float(score),
        snippet=doc.page_content[:SNIPPET_CHARS],
        page=m.get("page"),
        paragraph_start=m.get("paragraph_start"),
        paragraph_end=m.get("paragraph_end"),
    )


def answer(
    question: str,
    embedding_key: str,
    llm_key: str,
    top_k: int = 5,
    corpus: str = "default",
    history: Optional[List[dict]] = None,
    document_ids: Optional[List[int]] = None,
) -> AnswerResult:
    """Retrieve top-k chunks from the embedding's index and answer with the chosen LLM.

    Synchronous (blocking network/CPU); call via asyncio.to_thread from async code.
    Raises UnknownModelError / ModelNotConfiguredError for bad keys and
    GenerationError for provider failures or empty output.
    """
    t0 = time.perf_counter()
    emb_spec = registry.EMBEDDINGS.get(embedding_key)
    llm_spec = registry.LLMS.get(llm_key)
    if emb_spec is None:
        raise registry.UnknownModelError(f"Unknown embedding model: {embedding_key!r}")
    if llm_spec is None:
        raise registry.UnknownModelError(f"Unknown LLM: {llm_key!r}")

    def result(text, sources, contexts, t_ret, t_gen, generated, tokens=None):
        return AnswerResult(
            answer=text, sources=sources, contexts=contexts,
            embedding_key=embedding_key, embedding_model_id=emb_spec.model_id,
            llm_key=llm_key, llm_model_id=llm_spec.model_id,
            retrieval_ms=t_ret, generation_ms=t_gen,
            total_ms=(time.perf_counter() - t0) * 1000, generated=generated, tokens_used=tokens,
        )

    doc_ids = [int(i) for i in document_ids] if document_ids else None
    try:
        hits = vector_store_service.search(corpus, embedding_key, question, top_k, document_ids=doc_ids)
    except registry.ModelNotConfiguredError:
        raise
    except Exception as e:
        raise GenerationError(f"Retrieval with embedding '{embedding_key}' failed: {e}") from e
    retrieval_ms = (time.perf_counter() - t0) * 1000

    if not hits:
        empty_msg = (
            f"Các tài liệu đã chọn chưa có dữ liệu được lập chỉ mục cho embedding {embedding_key}."
            if doc_ids
            else f"Chưa có tài liệu nào được lập chỉ mục cho embedding {embedding_key}."
        )
        return result(
            empty_msg,
            [], [], retrieval_ms, 0.0, False,
        )

    sources = [_source_from(i, d, s) for i, (d, s) in enumerate(hits, start=1)]
    contexts = [d.page_content for d, _ in hits]

    messages: list = [SystemMessage(content=prompts.SYSTEM_PROMPT)]
    for msg in (history or [])[-MAX_HISTORY:]:
        if msg.get("role") == "user":
            messages.append(HumanMessage(content=msg["content"]))
        elif msg.get("role") == "assistant":
            messages.append(AIMessage(content=msg["content"]))
    messages.append(HumanMessage(
        content=f"Ngữ cảnh:\n{prompts.format_context(sources, contexts)}\n\nCâu hỏi: {question}"
    ))

    t1 = time.perf_counter()
    try:
        response = registry.get_llm(llm_key).invoke(messages)
    except registry.ModelNotConfiguredError:
        raise
    except Exception as e:
        raise GenerationError(f"LLM '{llm_key}' ({llm_spec.model_id}) failed: {e}") from e
    generation_ms = (time.perf_counter() - t1) * 1000

    content = response.content
    if isinstance(content, list):  # content blocks
        content = "".join(b.get("text", "") if isinstance(b, dict) else str(b) for b in content)
    content = (content or "").strip()
    if not content:
        reason = (getattr(response, "response_metadata", None) or {}).get("finish_reason")
        hint = " (finish_reason=length: output budget exhausted)" if reason == "length" else ""
        raise GenerationError(f"LLM '{llm_key}' ({llm_spec.model_id}) returned an empty answer{hint}")

    usage = getattr(response, "usage_metadata", None) or {}
    return result(content, sources, contexts, retrieval_ms, generation_ms, True, usage.get("total_tokens"))


class RAGService:
    """Main service that orchestrates the RAG pipeline."""
    
    def __init__(self):
        self.document_processor = document_processor
        self.vector_store = vector_store_service
        self.llm_service = llm_service
        logger.info("RAG service initialized")
    
    async def search_documents(
        self,
        query: str,
        document_ids: Optional[List[int]] = None,
        max_results: int = 10
    ) -> Dict[str, Any]:
        """
        Search documents using vector similarity.
        
        Args:
            query: Search query
            document_ids: Optional specific documents to search
            max_results: Maximum number of results
            
        Returns:
            Dict containing search results
        """
        try:
            key = next(
                (k for k, sp in registry.EMBEDDINGS.items() if registry.is_configured(sp)),
                "phobert",
            )
            search_results = await asyncio.to_thread(
                self.vector_store.search, "default", key, query, max_results, document_ids
            )
            
            # Format results
            formatted_results = []
            for doc, score in search_results:
                result = {
                    'document_id': doc.metadata.get('document_id'),
                    'filename': doc.metadata.get('filename'),
                    'chunk_id': doc.metadata.get('chunk_id'),
                    'content': doc.page_content,
                    'relevance_score': score,
                    'chunk_index': doc.metadata.get('chunk_index')
                }
                formatted_results.append(result)
            
            return {
                'results': formatted_results,
                'total_results': len(formatted_results),
                'query': query
            }
            
        except Exception as e:
            logger.error(f"Error searching documents: {str(e)}")
            raise
    
    async def delete_document_from_rag(
        self,
        document_model: DocumentModel,
        db: Session
    ) -> bool:
        """
        Remove document from RAG system (vector store and file system).
        
        Args:
            document_model: Document to remove
            db: Database session
            
        Returns:
            bool: Success status
        """
        try:
            document_id = document_model.id
            file_path = document_model.file_path

            # Remove vectors from every rs_* collection (blocking -> worker thread)
            await asyncio.to_thread(self.vector_store.delete_document, document_id)

            # Clean up file, then the DB row (cascades to document_indexes)
            await self.document_processor.cleanup_file(file_path)
            db.delete(document_model)
            db.commit()

            # An index job may have added vectors between the first delete and the
            # row removal; it will clean up itself, but sweep once more (cheap).
            await asyncio.to_thread(self.vector_store.delete_document, document_id)
            
            logger.info(f"Document {document_model.id} removed from RAG system")
            return True
            
        except Exception as e:
            logger.error(f"Error removing document from RAG: {str(e)}")
            return False
    
    def _update_document_model(
        self, 
        document_model: DocumentModel, 
        update_data: DocumentUpdate, 
        db: Session
    ) -> None:
        """Update document model with new data."""
        for field, value in update_data.dict(exclude_unset=True).items():
            setattr(document_model, field, value)
        db.commit()
        db.refresh(document_model)
    
    def _get_conversation_history(
        self, 
        conversation_id: int, 
        db: Session,
        limit: int = 10
    ) -> List[Dict[str, str]]:
        """Get recent conversation history."""
        try:
            messages = db.query(Message)\
                .filter(Message.conversation_id == conversation_id)\
                .order_by(Message.created_at.desc())\
                .limit(limit)\
                .all()
            
            # Reverse to get chronological order
            messages.reverse()
            
            history = []
            for msg in messages:
                history.append({
                    'role': msg.role,
                    'content': msg.content
                })
            
            return history
            
        except Exception as e:
            logger.error(f"Error getting conversation history: {str(e)}")
            return []
    
    async def get_rag_stats(self, db: Session) -> Dict[str, Any]:
        """Get RAG system statistics."""
        try:
            # Document stats
            total_docs = db.query(DocumentModel).filter(DocumentModel.corpus == 'default').count()
            processed_docs = db.query(DocumentModel)\
                .filter(DocumentModel.is_processed == True).count()
            failed_docs = db.query(DocumentModel)\
                .filter(DocumentModel.processing_status == ProcessingStatus.FAILED).count()
            
            # Vector store stats
            vector_stats = await asyncio.to_thread(self.vector_store.stats)
            
            # Conversation stats
            total_conversations = db.query(Conversation).count()
            total_messages = db.query(Message).count()
            
            return {
                'documents': {
                    'total': total_docs,
                    'processed': processed_docs,
                    'failed': failed_docs,
                    'processing_rate': round(processed_docs / total_docs * 100, 2) if total_docs > 0 else 0
                },
                'vector_store': vector_stats,
                'conversations': {
                    'total': total_conversations,
                    'total_messages': total_messages,
                    'avg_messages_per_conversation': round(total_messages / total_conversations, 2) if total_conversations > 0 else 0
                }
            }
            
        except Exception as e:
            logger.error(f"Error getting RAG stats: {str(e)}")
            return {}
    
    def health_check(self) -> Dict[str, bool]:
        """Check health of all RAG components."""
        return {
            'document_processor': True,  # No specific health check needed
            'vector_store': self.vector_store.health_check(),
        }


# Global instance
rag_service = RAGService()
