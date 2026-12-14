"""Benchmark corpus ('bench'): ingest a directory and hash what is indexed."""
import hashlib
import logging
import mimetypes
from pathlib import Path
from typing import List

from sqlalchemy.orm import Session

from ..models.document import Document, DocumentIndex
from ..services.document_processor import SUPPORTED_TYPES, file_sha256
from ..services.indexing import index_document

logger = logging.getLogger(__name__)


def ingest_corpus(db: Session, directory: str, embedding_keys: List[str], corpus: str = "bench") -> List[int]:
    """Create a Document per pdf/docx/txt file (skipping content already present) and
    index it for every requested embedding that is not yet ``ready``. Idempotent."""
    root = Path(directory)
    if not root.is_dir():
        raise FileNotFoundError(f"Corpus directory not found: {directory}")
    files = sorted(p for p in root.iterdir() if p.is_file() and p.suffix.lower().lstrip(".") in SUPPORTED_TYPES)
    ids: List[int] = []
    for path in files:
        digest = file_sha256(str(path))
        doc = (
            db.query(Document)
            .filter(Document.corpus == corpus, Document.content_hash == digest)
            .first()
        )
        if doc is None:
            doc = Document(
                filename=path.name, original_filename=path.name, file_path=str(path.resolve()),
                file_size=path.stat().st_size, file_type=path.suffix.lower(),
                mime_type=mimetypes.guess_type(path.name)[0], corpus=corpus, content_hash=digest,
            )
            db.add(doc)
            db.commit()
            db.refresh(doc)
        ready = {
            r.embedding_key for r in db.query(DocumentIndex)
            .filter(DocumentIndex.document_id == doc.id, DocumentIndex.status == "ready")
        }
        missing = [k for k in embedding_keys if k not in ready]
        if missing:
            logger.info("Indexing %s for %s", path.name, missing)
            index_document(db, doc.id, missing)
        ids.append(doc.id)
    return ids


def corpus_hash(db: Session, corpus: str, embedding_key: str) -> str:
    """sha256 over the sorted content hashes of documents whose index is ready."""
    rows = (
        db.query(Document.content_hash)
        .join(DocumentIndex, DocumentIndex.document_id == Document.id)
        .filter(Document.corpus == corpus, DocumentIndex.embedding_key == embedding_key,
                DocumentIndex.status == "ready")
        .all()
    )
    hashes = sorted(h for (h,) in rows if h)
    return hashlib.sha256("\n".join(hashes).encode("utf-8")).hexdigest()
