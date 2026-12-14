"""Ragas scoring with the judge models from the registry.

Ragas API as confirmed by a spike against the pinned version (ragas 0.4.4,
langchain-core 1.9.4, judge openai/gpt-4o-mini + openai/text-embedding-3-small via
OpenRouter, one Vietnamese sample, all four metrics returned a score):

- ``from ragas import SingleTurnSample`` with ``user_input``, ``response``,
  ``retrieved_contexts`` (list[str]) and ``reference``.
- Metrics (legacy classes, still functional in 0.4.4; they emit DeprecationWarning
  pointing at ``ragas.metrics.collections``, which needs a different client factory):
  ``Faithfulness(llm=)``, ``ResponseRelevancy(llm=, embeddings=)`` (= Answer
  Relevancy), ``LLMContextPrecisionWithReference(llm=)``, ``LLMContextRecall(llm=)``.
- Judges are wrapped with ``ragas.llms.LangchainLLMWrapper(chat_model)`` and
  ``ragas.embeddings.LangchainEmbeddingsWrapper(embeddings)``.
- Scoring is ``await metric.single_turn_ascore(sample)`` -> float, run through
  ``asyncio.run`` in the runner thread. ``ragas.evaluate()`` is NOT used (uvloop +
  nest_asyncio inside uvicorn).
- ResponseRelevancy asks the judge for 3 generated questions via ``n=3``; OpenRouter
  returns a single generation ("LLM returned 1 generations instead of requested 3"):
  ragas proceeds with 1, so the score is based on one generated question. This is
  recorded in the manifest notes.
- Single sample, 4 metrics: roughly 3-10 s per metric sequentially.

Each metric is scored independently: a failing metric becomes ``None`` (never 0)
and its error is appended to the returned error string.
"""
import asyncio
import warnings
from typing import Dict, List, Optional, Tuple

from ..services.providers import registry

METRICS = ("faithfulness", "answer_relevancy", "context_precision", "context_recall")


class RagasScorer:
    def __init__(self, llm=None, embeddings=None):
        self._llm = llm
        self._embeddings = embeddings
        self._metrics: Optional[dict] = None

    def _build(self) -> dict:
        if self._metrics is None:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", DeprecationWarning)
                from ragas.embeddings import LangchainEmbeddingsWrapper
                from ragas.llms import LangchainLLMWrapper
                from ragas.metrics import (
                    Faithfulness, LLMContextPrecisionWithReference, LLMContextRecall, ResponseRelevancy,
                )

                llm = LangchainLLMWrapper(self._llm or registry.get_judge_llm())
                emb = LangchainEmbeddingsWrapper(self._embeddings or registry.get_judge_embeddings())
                self._metrics = {
                    "faithfulness": Faithfulness(llm=llm),
                    "answer_relevancy": ResponseRelevancy(llm=llm, embeddings=emb),
                    "context_precision": LLMContextPrecisionWithReference(llm=llm),
                    "context_recall": LLMContextRecall(llm=llm),
                }
        return self._metrics

    async def ascore(
        self, user_input: str, response: str, contexts: List[str], reference: str
    ) -> Tuple[Dict[str, Optional[float]], Optional[str]]:
        from ragas import SingleTurnSample

        try:
            metrics = self._build()
        except Exception as e:  # judge not configured, ragas import problem
            msg = f"scorer setup: {type(e).__name__}: {e}"[:500]
            return {m: None for m in METRICS}, msg
        sample = SingleTurnSample(
            user_input=user_input, response=response, retrieved_contexts=list(contexts), reference=reference,
        )

        async def one(name: str):
            try:
                value = await metrics[name].single_turn_ascore(sample)
                if value is None or value != value:  # None / NaN is a failure, not a score
                    return name, None, f"{name}: no score returned"
                return name, float(value), None
            except Exception as e:
                return name, None, f"{name}: {type(e).__name__}: {str(e)[:200]}"

        results = await asyncio.gather(*(one(n) for n in METRICS))
        scores = {name: value for name, value, _ in results}
        errors = [err for _, _, err in results if err]
        return scores, ("; ".join(errors) if errors else None)
