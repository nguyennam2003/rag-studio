"""Conversation titles via the judge LLM. Answer generation lives in rag_service.answer()."""
import asyncio
import logging

from langchain_core.messages import HumanMessage

from .providers import registry

logger = logging.getLogger(__name__)


def _fallback(first_message: str) -> str:
    return first_message[:30] + "..." if len(first_message) > 30 else first_message


class LLMService:
    async def generate_conversation_title(self, first_message: str) -> str:
        """Short title from the first message; falls back to a truncated message on any failure."""
        prompt = (
            "Đặt một tiêu đề ngắn (tối đa 6 từ, cùng ngôn ngữ với tin nhắn) cho cuộc hội thoại "
            f'bắt đầu bằng tin nhắn sau. Chỉ trả về tiêu đề.\n\n"{first_message}"'
        )
        try:
            response = await asyncio.to_thread(
                registry.get_judge_llm().invoke, [HumanMessage(content=prompt)]
            )
            title = (response.content or "").strip().strip('"').strip("'")
            if not title:
                return _fallback(first_message)
            return title[:47] + "..." if len(title) > 50 else title
        except Exception as e:
            logger.warning("Title generation failed, using fallback: %s", e)
            return _fallback(first_message)


llm_service = LLMService()
