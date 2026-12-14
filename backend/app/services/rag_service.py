"""
RAG (Retrieval-Augmented Generation) service that orchestrates document processing,
vector storage, and LLM response generation.
"""
import logging
from typing import Dict, Any, Optional, List
import asyncio
from datetime import datetime

from sqlalchemy.orm import Session
from ..models.document import Document as DocumentModel
from ..models.chat import Conversation, Message
from ..schemas.document import DocumentUpdate, ProcessingStatus
from ..schemas.chat import MessageRole, MessageType

from .document_processor import document_processor
from .vector_store import vector_store_service
from .providers import registry
from .llm_service import llm_service

logger = logging.getLogger(__name__)


class RAGService:
    """Main service that orchestrates the RAG pipeline."""
    
    def __init__(self):
        self.document_processor = document_processor
        self.vector_store = vector_store_service
        self.llm_service = llm_service
        logger.info("RAG service initialized")
    
    async def generate_rag_response(
        self,
        user_query: str,
        conversation_id: Optional[int] = None,
        document_ids: Optional[List[int]] = None,
        db: Optional[Session] = None,
        **llm_kwargs
    ) -> Dict[str, Any]:
        """
        Generate RAG-enhanced response to user query.
        
        Args:
            user_query: User's question
            conversation_id: Optional conversation ID for history
            document_ids: Optional specific documents to search
            db: Database session for conversation history
            **llm_kwargs: Additional arguments for LLM
            
        Returns:
            Dict containing response and metadata
        """
        try:
            logger.info(f"Generating RAG response for query: {user_query[:50]}...")
            
            # Get conversation history if available
            conversation_history = []
            if conversation_id and db:
                conversation_history = self._get_conversation_history(conversation_id, db)
            
            # Generate response using LLM service with RAG
            response_data = await self.llm_service.generate_response(
                user_query=user_query,
                conversation_history=conversation_history,
                use_rag=True,
                document_ids=document_ids,
                **llm_kwargs
            )
            
            logger.info(f"RAG response generated successfully")
            return response_data
            
        except Exception as e:
            logger.error(f"Error generating RAG response: {str(e)}")
            raise
    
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
            'llm_service': self.llm_service.health_check()
        }


# Global instance
rag_service = RAGService()
