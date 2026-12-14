"""
Indexing pipeline: parse -> chunk once -> index into every configured embedding.

Synchronous by design. Call from async code via ``asyncio.to_thread``; background
jobs use ``run_index_job`` which opens its own DB session.
"""
import logging
from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy.orm import Session

from ..core.database import SessionLocal
from ..models.document import Document as DocumentModel, DocumentIndex
from .document_processor import chunk_document, file_sha256, parse_file
from .providers import registry
from .vector_store import collection_name, vector_store_service

logger = logging.getLogger(__name__)


def _exists(db: Session, document_id: int) -> bool:
    return db.query(DocumentModel.id).filter(DocumentModel.id == document_id).first() is not None


def _now():
    return datetime.now(timezone.utc)


def _upsert_index(db: Session, doc: DocumentModel, key: str, **fields) -> DocumentIndex:
    row = (
        db.query(DocumentIndex)
        .filter(DocumentIndex.document_id == doc.id, DocumentIndex.embedding_key == key)
        .first()
    )
    if row is None:
        row = DocumentIndex(
            document_id=doc.id, embedding_key=key,
            collection_name=collection_name(doc.corpus, key),
        )
        db.add(row)
    row.collection_name = collection_name(doc.corpus, key)
    for k, v in fields.items():
        setattr(row, k, v)
    db.commit()
    return row


def default_embedding_keys() -> List[str]:
    return [k for k, spec in registry.EMBEDDINGS.items() if registry.is_configured(spec)]


def index_document(db: Session, document_id: int, embedding_keys: Optional[List[str]] = None) -> None:
    doc = db.get(DocumentModel, document_id)
    if doc is None:
        return
    corpus = doc.corpus or "default"

    # 1. parse + chunk once
    doc.processing_status = "processing"
    doc.error_message = None
    db.commit()
    try:
        units = parse_file(doc.file_path, doc.file_type)
        content_hash = file_sha256(doc.file_path)
        chunks = chunk_document(
            units, document_id=doc.id, filename=doc.original_filename,
            file_type=doc.file_type, content_hash=content_hash,
        )
        text = "\n\n".join(u.text for u in units)
    except Exception as e:
        logger.error("Parsing document %s failed: %s", document_id, e)
        db.rollback()
        doc = db.get(DocumentModel, document_id)
        if doc is not None:
            doc.processing_status = "failed"
            doc.is_processed = False
            doc.error_message = str(e)[:2000]
            db.commit()
        return

    doc.content_hash = content_hash
    doc.chunk_count = len(chunks)
    doc.word_count = len(text.split())
    doc.content_preview = text[:500] + "..." if len(text) > 500 else text
    doc.is_processed = True
    doc.processing_status = "completed"
    doc.processed_at = _now()
    db.commit()

    # 2. index into each embedding; one failing model never aborts the others
    keys = embedding_keys if embedding_keys is not None else default_embedding_keys()
    for key in keys:
        try:
            _upsert_index(db, doc, key, status="processing", error=None)
            vector_store_service.delete_document_from(corpus, key, document_id)
            vector_store_service.add_chunks(corpus, key, chunks)
            if not _exists(db, document_id):  # deleted while we were embedding
                vector_store_service.delete_document_from(corpus, key, document_id)
                return
            _upsert_index(db, doc, key, status="ready", chunk_count=len(chunks),
                          error=None, indexed_at=_now())
        except Exception as e:
            db.rollback()
            if not _exists(db, document_id):
                vector_store_service.delete_document_from(corpus, key, document_id)
                return
            logger.error("Indexing document %s with %s failed: %s", document_id, key, e)
            try:
                vector_store_service.delete_document_from(corpus, key, document_id)
            except Exception:
                pass
            _upsert_index(db, doc, key, status="failed", chunk_count=0, error=str(e)[:2000])


def run_index_job(document_id: int, embedding_keys: Optional[List[str]] = None) -> None:
    """Background entry point: owns its DB session (never pass a request session)."""
    db = SessionLocal()
    try:
        index_document(db, document_id, embedding_keys)
    except Exception:
        logger.exception("Index job for document %s crashed", document_id)
    finally:
        db.close()
