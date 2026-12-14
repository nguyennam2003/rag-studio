"""
API routes for chat functionality (send messages, get history, WebSocket).
"""
import logging
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from sqlalchemy.orm import Session
import asyncio
import json
import uuid
from dataclasses import asdict
from datetime import datetime

from ...core.database import get_db
from ...models.chat import Conversation, Message
from ...schemas.chat import (
    ChatRequest,
    ChatResponse,
    ConversationResponse,
    ConversationListResponse,
    ChatHistoryResponse,
    MessageResponse,
    MessageRole,
    MessageType,
    ConversationCreate,
    MessageCreate
)
from ...core.config import settings
from ...services.providers import registry
from ...services.rag_service import AnswerResult, GenerationError, answer, rag_service

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/chat", tags=["chat"])


class ConnectionManager:
    """WebSocket connection manager for real-time chat."""
    
    def __init__(self):
        self.active_connections: List[WebSocket] = []
        self.conversation_connections: dict = {}
    
    async def connect(self, websocket: WebSocket, conversation_id: str):
        await websocket.accept()
        if websocket not in self.active_connections:
            self.active_connections.append(websocket)
        if conversation_id not in self.conversation_connections:
            self.conversation_connections[conversation_id] = []
        if websocket not in self.conversation_connections[conversation_id]:
            self.conversation_connections[conversation_id].append(websocket)
    
    def disconnect(self, websocket: WebSocket, conversation_id: str):
        # Safely remove from active connections
        try:
            if websocket in self.active_connections:
                self.active_connections.remove(websocket)
        except ValueError:
            pass
        # Safely remove from conversation mapping
        if conversation_id in self.conversation_connections:
            try:
                if websocket in self.conversation_connections[conversation_id]:
                    self.conversation_connections[conversation_id].remove(websocket)
                # Clean up empty lists
                if not self.conversation_connections[conversation_id]:
                    del self.conversation_connections[conversation_id]
            except ValueError:
                pass
    
    async def send_personal_message(self, message: str, websocket: WebSocket):
        await websocket.send_text(message)
    
    async def send_to_conversation(self, message: str, conversation_id: str):
        if conversation_id in self.conversation_connections:
            # Iterate over a copy to allow safe mutation during iteration
            for connection in list(self.conversation_connections[conversation_id]):
                try:
                    await connection.send_text(message)
                except Exception:
                    # Remove stale/broken connections
                    self.disconnect(connection, conversation_id)


manager = ConnectionManager()


def _resolve_models(chat_request: ChatRequest) -> tuple:
    """Validate keys against the registry: unknown -> 422, not configured -> 400 (names the model)."""
    emb_key = chat_request.embedding_model or settings.default_embedding
    llm_key = chat_request.llm_model or settings.default_llm
    checks = (("embedding", emb_key, registry.EMBEDDINGS), ("LLM", llm_key, registry.LLMS))
    for kind, key, table in checks:  # unknown keys first (422), then configuration (400)
        if key not in table:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Unknown {kind} model '{key}'. Allowed: {', '.join(table)}",
            )
    for kind, key, table in checks:
        spec = table[key]
        if not registry.is_configured(spec):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{kind} model '{key}' ({spec.model_id}) is not configured (missing OPENROUTER_API_KEY)",
            )
    return emb_key, llm_key


async def process_chat(
    chat_request: ChatRequest,
    session_id: Optional[str],
    db: Session,
) -> tuple[Message, Conversation, AnswerResult]:
    """Shared by REST /chat/send and the WebSocket handler.

    Raises HTTPException (404/400/422) for bad input and GenerationError for
    provider failures / empty LLM output (callers map it to 502 / WS error).
    """
    emb_key, llm_key = _resolve_models(chat_request)

    conversation = None
    if chat_request.conversation_id:
        conversation = db.query(Conversation).filter(Conversation.id == chat_request.conversation_id).first()
        if not conversation:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    else:
        session_id = session_id or chat_request.session_id
        if session_id:
            conversation = db.query(Conversation).filter(Conversation.session_id == session_id).first()
        if not conversation:
            conversation = Conversation(session_id=session_id or str(uuid.uuid4()))
            db.add(conversation)
            db.commit()
            db.refresh(conversation)

    # History is read before the new question is stored; chat only (benchmark passes None).
    history = rag_service._get_conversation_history(conversation.id, db)

    db.add(Message(
        conversation_id=conversation.id,
        content=chat_request.message,
        role=MessageRole.USER.value,
        message_type=MessageType.TEXT.value,
    ))
    db.commit()

    result: AnswerResult = await asyncio.to_thread(
        answer,
        chat_request.message,
        emb_key,
        llm_key,
        chat_request.top_k,
        "default",
        history,
        chat_request.document_ids,
    )

    ai_message = Message(
        conversation_id=conversation.id,
        content=result.answer,
        role=MessageRole.ASSISTANT.value,
        message_type=MessageType.TEXT.value,
        sources_used=json.dumps([asdict(s) for s in result.sources]),
        context_chunks=json.dumps(result.contexts),
        tokens_used=result.tokens_used,
        processing_time=f"{result.total_ms:.0f}ms",
        model_used=result.llm_model_id,
        embedding_model=result.embedding_model_id,
        latency=json.dumps(_latency(result)),
    )
    db.add(ai_message)

    conversation.total_messages = (conversation.total_messages or 0) + 2
    conversation.last_message_at = datetime.utcnow()
    if conversation.total_messages == 2 and not conversation.title:
        conversation.title = await rag_service.llm_service.generate_conversation_title(chat_request.message)

    db.commit()
    db.refresh(ai_message)
    db.refresh(conversation)
    logger.info("Chat processed: conversation=%s llm=%s emb=%s total_ms=%.0f",
                conversation.id, llm_key, emb_key, result.total_ms)
    return ai_message, conversation, result


def _latency(result: AnswerResult) -> dict:
    return {
        "retrieval_ms": round(result.retrieval_ms, 1),
        "generation_ms": round(result.generation_ms, 1),
        "total_ms": round(result.total_ms, 1),
    }


@router.post("/send", response_model=ChatResponse)
async def send_message(
    chat_request: ChatRequest,
    db: Session = Depends(get_db)
):
    """
    Send a chat message and get an answer with citations.

    - **message**: User message content
    - **conversation_id** / **session_id**: existing or new conversation
    - **embedding_model**: registry key (ada-002, bge-m3, phobert); default from settings
    - **llm_model**: registry key (llama3, mistral, gemini); default from settings
    - **top_k**: 1-10 chunks (default 5)
    """
    try:
        ai_message, conversation, result = await process_chat(chat_request, None, db)
    except HTTPException:
        raise
    except GenerationError as e:
        logger.error("Generation failed: %s", e)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e))
    except registry.ModelNotConfiguredError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        logger.error(f"Error processing chat message: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error processing message: {str(e)}"
        )

    return ChatResponse(
        message=MessageResponse.from_orm(ai_message),
        conversation=ConversationResponse.from_orm(conversation),
        processing_info={
            'tokens_used': result.tokens_used or 0,
            'processing_time': ai_message.processing_time,
            'sources_count': len(result.sources),
            'relevance_score': 'None',
            'latency': _latency(result),
        }
    )


@router.get("/conversations", response_model=ConversationListResponse)
async def list_conversations(
    page: int = 1,
    size: int = 20,
    db: Session = Depends(get_db)
):
    """Get paginated list of conversations."""
    try:
        # Get total count
        total = db.query(Conversation).count()
        
        # Apply pagination
        offset = (page - 1) * size
        conversations = db.query(Conversation)\
            .filter(Conversation.is_active == True)\
            .order_by(Conversation.last_message_at.desc())\
            .offset(offset)\
            .limit(size)\
            .all()
        
        # Calculate pagination info
        has_next = offset + size < total
        has_prev = page > 1
        
        return ConversationListResponse(
            conversations=[ConversationResponse.from_orm(conv) for conv in conversations],
            total=total,
            page=page,
            size=size,
            has_next=has_next,
            has_prev=has_prev
        )
        
    except Exception as e:
        logger.error(f"Error listing conversations: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error listing conversations: {str(e)}"
        )


@router.get("/conversations/{conversation_id}/history", response_model=ChatHistoryResponse)
async def get_conversation_history(
    conversation_id: int,
    db: Session = Depends(get_db)
):
    """Get full conversation history."""
    conversation = db.query(Conversation)\
        .filter(Conversation.id == conversation_id)\
        .first()
    
    if not conversation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found"
        )
    
    messages = db.query(Message)\
        .filter(Message.conversation_id == conversation_id)\
        .order_by(Message.created_at.asc())\
        .all()
    
    return ChatHistoryResponse(
        conversation=ConversationResponse.from_orm(conversation),
        messages=[MessageResponse.from_orm(msg) for msg in messages],
        total_messages=len(messages)
    )


@router.put("/conversations/{conversation_id}")
async def update_conversation_title(
    conversation_id: int,
    title_data: dict,
    db: Session = Depends(get_db)
):
    """Update conversation title."""
    conversation = db.query(Conversation)\
        .filter(Conversation.id == conversation_id)\
        .first()
    
    if not conversation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found"
        )
    
    try:
        # Update title
        new_title = title_data.get("title", "").strip()
        if not new_title:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Title cannot be empty"
            )
        
        conversation.title = new_title
        db.commit()
        db.refresh(conversation)
        
        logger.info(f"Conversation title updated: {conversation_id} -> '{new_title}'")
        return ConversationResponse.from_orm(conversation)
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating conversation title {conversation_id}: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error updating conversation title: {str(e)}"
        )


@router.delete("/conversations/{conversation_id}")
async def delete_conversation(
    conversation_id: int,
    db: Session = Depends(get_db)
):
    """Delete a conversation and all its messages."""
    conversation = db.query(Conversation)\
        .filter(Conversation.id == conversation_id)\
        .first()
    
    if not conversation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found"
        )
    
    try:
        # Delete all messages (cascade should handle this, but explicit is better)
        db.query(Message)\
            .filter(Message.conversation_id == conversation_id)\
            .delete()
        
        # Delete conversation
        db.delete(conversation)
        db.commit()
        
        logger.info(f"Conversation deleted: {conversation_id}")
        return {"message": "Conversation deleted successfully"}
        
    except Exception as e:
        logger.error(f"Error deleting conversation {conversation_id}: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error deleting conversation: {str(e)}"
        )


@router.websocket("/ws/{session_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    session_id: str,
    db: Session = Depends(get_db)
):
    """
    WebSocket endpoint for real-time chat.
    
    Expected message format:
    {
        "type": "chat_message",
        "message": "User message content",
        "conversation_id": 123,  // optional
        "use_rag": true,         // optional
        "max_tokens": 1000,      // optional (ignored)
        "temperature": 0.7,      // optional (ignored)
        "embedding_model": "bge-m3",  // optional registry key
        "llm_model": "gemini",        // optional registry key
        "top_k": 5,                   // optional, 1-10
        "document_ids": [1, 2]        // optional, null/empty = all documents
    }
    """
    await manager.connect(websocket, session_id)
    
    try:
        while True:
            # Receive message from client
            data = await websocket.receive_text()
            
            try:
                message_data = json.loads(data)
                
                if message_data.get("type") == "chat_message":
                    # Create chat request (invalid values -> error message, socket stays open)
                    try:
                        chat_request = ChatRequest(
                            message=message_data["message"],
                            conversation_id=message_data.get("conversation_id"),
                            session_id=session_id,
                            use_rag=message_data.get("use_rag", True),
                            max_tokens=message_data.get("max_tokens"),
                            temperature=message_data.get("temperature"),
                            embedding_model=message_data.get("embedding_model"),
                            llm_model=message_data.get("llm_model"),
                            top_k=message_data.get("top_k") or 5,
                            document_ids=message_data.get("document_ids"),
                        )
                    except (KeyError, ValidationError) as e:
                        await manager.send_personal_message(
                            json.dumps({"type": "error", "message": f"Invalid chat message: {e}"}),
                            websocket
                        )
                        continue

                    await manager.send_personal_message(
                        json.dumps({"type": "typing", "status": "started"}),
                        websocket
                    )

                    try:
                        ai_message, conversation, result = await process_chat(chat_request, session_id, db)
                        latency = _latency(result)
                        response_message = {
                            "type": "chat_response",
                            "message": {
                                "id": ai_message.id,
                                "content": ai_message.content,
                                "role": ai_message.role,
                                "created_at": ai_message.created_at.isoformat(),
                                "sources_used": [asdict(s) for s in result.sources],
                                "relevance_score": None,
                                "model_used": result.llm_model_id,
                                "embedding_model": result.embedding_model_id,
                                "latency": latency,
                                "processing_time": ai_message.processing_time,
                            },
                            "conversation": {
                                "id": conversation.id,
                                "session_id": conversation.session_id,
                                "title": conversation.title,
                                "total_messages": conversation.total_messages
                            },
                            "processing_info": {
                                "tokens_used": result.tokens_used or 0,
                                "processing_time": ai_message.processing_time,
                                "sources_count": len(result.sources)
                            }
                        }
                        await manager.send_personal_message(json.dumps(response_message), websocket)

                    except Exception as e:
                        db.rollback()
                        detail = e.detail if isinstance(e, HTTPException) else str(e)
                        if not isinstance(e, (HTTPException, GenerationError)):
                            logger.error(f"WebSocket chat error: {e}")
                            detail = f"Error processing message: {detail}"
                        await manager.send_personal_message(
                            json.dumps({"type": "error", "message": detail}),
                            websocket
                        )

                    finally:
                        await manager.send_personal_message(
                            json.dumps({"type": "typing", "status": "stopped"}),
                            websocket
                        )

                else:
                    # Unknown message type
                    await manager.send_personal_message(
                        json.dumps({
                            "type": "error",
                            "message": "Unknown message type"
                        }),
                        websocket
                    )
                    
            except json.JSONDecodeError:
                await manager.send_personal_message(
                    json.dumps({
                        "type": "error",
                        "message": "Invalid JSON format"
                    }),
                    websocket
                )
                
    except WebSocketDisconnect as e:
        manager.disconnect(websocket, session_id)
        try:
            code = getattr(e, "code", None)
        except Exception:
            code = None
        logger.info(f"WebSocket disconnected: {session_id} code={code}")
    except Exception as e:
        logger.error(f"WebSocket error: {str(e)}")
        manager.disconnect(websocket, session_id)
