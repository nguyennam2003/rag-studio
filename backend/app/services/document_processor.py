"""
Document processing service for handling file uploads and text extraction.
"""
import os
import re
import json
import uuid
import asyncio
import hashlib
import unicodedata
from dataclasses import dataclass
from typing import List, Optional, Dict, Any
from pathlib import Path
import aiofiles
import logging
from datetime import datetime

# Document processing imports
import pypdf
from docx import Document as DocxDocument

# LangChain imports
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_core.documents import Document

from ..core.config import settings
from ..models.document import Document as DocumentModel
from ..schemas.document import DocumentCreate, DocumentUpdate, ProcessingStatus

logger = logging.getLogger(__name__)


SUPPORTED_TYPES = ("pdf", "docx", "txt")


class IngestionError(ValueError):
    """Base class for errors raised while parsing an uploaded file."""


class UnsupportedFileError(IngestionError):
    pass


class EmptyDocumentError(IngestionError):
    pass


class EncodingError(IngestionError):
    pass


@dataclass
class ParsedUnit:
    text: str
    page: Optional[int] = None
    paragraph_start: Optional[int] = None
    paragraph_end: Optional[int] = None
    # DOCX only: (start, end, paragraph_number) spans of each paragraph inside `text`
    # (end exclusive, paragraph_number 1-based over all paragraphs of the file).
    paragraph_offsets: Optional[List[tuple]] = None


_H_SPACE = re.compile(r"[^\S\n]+")


def normalize_text(s: str) -> str:
    """NFC, collapse runs of spaces/tabs inside a line, trim lines, keep newlines."""
    s = unicodedata.normalize("NFC", s).replace("\r\n", "\n").replace("\r", "\n")
    return "\n".join(_H_SPACE.sub(" ", line).strip() for line in s.split("\n"))


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def chunk_config_hash() -> str:
    cfg = {"size": settings.chunk_size, "overlap": settings.chunk_overlap, "splitter": "recursive-v1"}
    return hashlib.sha256(json.dumps(cfg, sort_keys=True).encode()).hexdigest()[:8]


def _parse_pdf(path: str) -> List[ParsedUnit]:
    units = []
    reader = pypdf.PdfReader(path)
    for i, page in enumerate(reader.pages, start=1):
        text = normalize_text(page.extract_text() or "").strip()
        if text:
            units.append(ParsedUnit(text=text, page=i))
    return units


def _parse_docx(path: str) -> List[ParsedUnit]:
    doc = DocxDocument(path)
    parts, offsets, pos = [], [], 0
    for number, para in enumerate(doc.paragraphs, start=1):
        text = normalize_text(para.text).strip()
        if not text:
            continue
        if parts:
            pos += 1  # the "\n" separator
        offsets.append((pos, pos + len(text), number))
        parts.append(text)
        pos += len(text)
    if not parts:
        return []
    return [ParsedUnit(
        text="\n".join(parts),
        paragraph_start=offsets[0][2],
        paragraph_end=offsets[-1][2],
        paragraph_offsets=offsets,
    )]


def _parse_txt(path: str) -> List[ParsedUnit]:
    with open(path, "rb") as f:
        raw = f.read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise EncodingError("TXT file must be UTF-8 encoded") from e
    text = normalize_text(text).strip()
    return [ParsedUnit(text=text)] if text else []


def parse_file(path: str, file_type: str) -> List[ParsedUnit]:
    """Parse a file into page/paragraph-aware units. Raises IngestionError subclasses."""
    file_type = file_type.lower().lstrip(".")
    if file_type not in SUPPORTED_TYPES:
        raise UnsupportedFileError(f"Unsupported file type: {file_type}")
    parser = {"pdf": _parse_pdf, "docx": _parse_docx, "txt": _parse_txt}[file_type]
    try:
        units = parser(path)
    except IngestionError:
        raise
    except Exception as e:
        raise IngestionError(f"Cannot read {file_type.upper()} file: {e}") from e
    if not units:
        raise EmptyDocumentError("No text content could be extracted from the file")
    return units


def chunk_document(
    units: List[ParsedUnit],
    *,
    document_id: int,
    filename: str,
    file_type: str,
    content_hash: str,
) -> List[Document]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=settings.chunk_size,
        chunk_overlap=settings.chunk_overlap,
        add_start_index=True,
    )
    chunks: List[Document] = []
    for unit in units:
        for piece in splitter.create_documents([unit.text]):
            idx = len(chunks)
            meta: Dict[str, Any] = {
                "document_id": int(document_id),
                "filename": filename,
                "file_type": file_type.lower().lstrip("."),
                "chunk_index": idx,
                "chunk_id": f"{document_id}:{idx}",
                "content_hash": content_hash,
            }
            if unit.page is not None:
                meta["page"] = unit.page
            if unit.paragraph_offsets:
                start = piece.metadata.get("start_index", 0)
                end = start + len(piece.page_content)
                nums = [n for (s, e, n) in unit.paragraph_offsets if s < end and e > start]
                if nums:
                    meta["paragraph_start"], meta["paragraph_end"] = nums[0], nums[-1]
            elif unit.paragraph_start is not None:
                meta["paragraph_start"], meta["paragraph_end"] = unit.paragraph_start, unit.paragraph_end
            chunks.append(Document(page_content=piece.page_content, metadata=meta))
    return chunks


class DocumentProcessor:
    """Service for processing uploaded documents."""
    
    def __init__(self):
        self.upload_dir = Path(settings.upload_dir)
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        
    
    async def save_uploaded_file(self, file_content: bytes, filename: str) -> str:
        """
        Save uploaded file to disk and return the file path.
        
        Args:
            file_content: Raw file content as bytes
            filename: Original filename
            
        Returns:
            str: Path to saved file
        """
        # Generate unique filename to avoid conflicts
        file_extension = Path(filename).suffix
        unique_filename = f"{uuid.uuid4()}{file_extension}"
        file_path = self.upload_dir / unique_filename
        
        async with aiofiles.open(file_path, 'wb') as f:
            await f.write(file_content)
        
        logger.info(f"File saved: {file_path}")
        return str(file_path)
    
    async def process_document(
        self, 
        file_path: str, 
        document_model: DocumentModel
    ) -> Dict[str, Any]:
        """
        Process a document: extract text, split into chunks.
        
        Args:
            file_path: Path to the uploaded file
            document_model: Database document model
            
        Returns:
            Dict containing processing results
        """
        try:
            logger.info(f"Starting processing for document {document_model.id}")
            
            units = parse_file(file_path, document_model.file_type)
            text_content = "\n\n".join(u.text for u in units)
            chunks = chunk_document(
                units,
                document_id=document_model.id,
                filename=document_model.original_filename,
                file_type=document_model.file_type,
                content_hash=file_sha256(file_path),
            )

            # Calculate statistics
            word_count = len(text_content.split())
            chunk_count = len(chunks)
            content_preview = text_content[:500] + "..." if len(text_content) > 500 else text_content

            processing_result = {
                'text_content': text_content,
                'chunks': chunks,
                'word_count': word_count,
                'chunk_count': chunk_count,
                'content_preview': content_preview,
                'status': ProcessingStatus.COMPLETED
            }
            
            logger.info(f"Document {document_model.id} processed successfully: {chunk_count} chunks, {word_count} words")
            return processing_result
            
        except Exception as e:
            logger.error(f"Error processing document {document_model.id}: {str(e)}")
            return {
                'status': ProcessingStatus.FAILED,
                'error_message': str(e)
            }
    
    def get_supported_file_types(self) -> List[str]:
        """Get list of supported file types."""
        return list(SUPPORTED_TYPES)
    
    def validate_file_type(self, filename: str) -> bool:
        """Validate if file type is supported."""
        file_extension = Path(filename).suffix.lower().replace('.', '')
        return file_extension in self.get_supported_file_types()
    
    def validate_file_size(self, file_size: int) -> bool:
        """Validate if file size is within limits."""
        return file_size <= settings.max_file_size
    
    async def cleanup_file(self, file_path: str) -> None:
        """Remove file from disk."""
        try:
            if os.path.exists(file_path):
                os.remove(file_path)
                logger.info(f"File cleaned up: {file_path}")
        except Exception as e:
            logger.error(f"Error cleaning up file {file_path}: {str(e)}")


# Global instance
document_processor = DocumentProcessor()
