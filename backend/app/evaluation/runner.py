"""Evaluation runner: create/validate a run, execute it in its own thread, write outputs.

``execute_run`` owns its DB session (``SessionLocal``) and scores with Ragas through
``asyncio.run`` (never inside the caller's event loop). Errors are recorded as
``generation_error`` / ``scoring_error`` rows with NULL scores, never as 0.
"""
import asyncio
import dataclasses
import json
import logging
import os
import threading
import time
import uuid
from datetime import datetime, timezone
from importlib import metadata
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from ..core.config import settings
from ..core.database import SessionLocal
from ..models.document import Document, DocumentIndex
from ..models.evaluation import EvaluationResult, EvaluationRun
from ..services import prompts, rag_service
from ..services.document_processor import chunk_config_hash
from ..services.providers import registry
from . import export
from .corpus import corpus_hash
from .dataset import QAItem, load_dataset
from .scoring import METRICS, RagasScorer

logger = logging.getLogger(__name__)

COMBO_IDS = {
    ("ada-002", "llama3"): "E01", ("ada-002", "mistral"): "E02", ("ada-002", "gemini"): "E03",
    ("bge-m3", "llama3"): "E04", ("bge-m3", "mistral"): "E05", ("bge-m3", "gemini"): "E06",
    ("phobert", "llama3"): "E07", ("phobert", "mistral"): "E08", ("phobert", "gemini"): "E09",
}

BENCH_CORPUS = "bench"
_CREATE_LOCK = threading.Lock()
RETRY_BACKOFF = (2, 4)  # seconds before retry 1 and 2 (max 2 retries)


class RunInProgressError(RuntimeError):
    pass


class CorpusNotReadyError(RuntimeError):
    pass


def _now():
    return datetime.now(timezone.utc)


def create_run(
    db: Session, dataset_path: str, embeddings: List[str], llms: List[str],
    limit: Optional[int] = None, top_k: int = 5,
) -> str:
    if not embeddings or not llms:
        raise ValueError("Select at least one embedding and one LLM")
    if not 1 <= top_k <= 10:
        raise ValueError("top_k must be between 1 and 10")
    if limit is not None and limit < 1:
        raise ValueError("limit must be >= 1")
    for key in embeddings:
        spec = registry.EMBEDDINGS.get(key)
        if spec is None:
            raise registry.UnknownModelError(f"Unknown embedding model: {key!r}")
        if not registry.is_configured(spec):
            raise registry.ModelNotConfiguredError(f"Embedding '{key}' is not configured")
    for key in llms:
        spec = registry.LLMS.get(key)
        if spec is None:
            raise registry.UnknownModelError(f"Unknown LLM: {key!r}")
        if not registry.is_configured(spec):
            raise registry.ModelNotConfiguredError(f"LLM '{key}' is not configured")

    dataset = load_dataset(dataset_path)
    items = dataset.items[:limit] if limit else dataset.items

    with _CREATE_LOCK:  # makes "check no active run + insert" atomic within this process
        if db.query(EvaluationRun.id).filter(EvaluationRun.status.in_(("queued", "running"))).first():
            raise RunInProgressError("An evaluation run is already queued or running")

        docs = db.query(Document).filter(Document.corpus == BENCH_CORPUS).all()
        if not docs:
            raise CorpusNotReadyError("Corpus 'bench' is empty; ingest it first (CLI --ingest)")
        problems = []
        for doc in docs:
            ready = {i.embedding_key for i in doc.indexes if i.status == "ready"}
            for key in embeddings:
                if key not in ready:
                    problems.append(f"{doc.original_filename} not ready for {key}")
        names = {d.original_filename for d in docs}
        for item in items:
            for src in item.reference_sources:
                if src.get("filename") not in names:
                    problems.append(f"{item.id}: reference file {src.get('filename')!r} not in corpus 'bench'")
        if problems:
            shown = "; ".join(problems[:5]) + (f" (+{len(problems) - 5} more)" if len(problems) > 5 else "")
            raise CorpusNotReadyError(shown)

        run_id = str(uuid.uuid4())
        config = {
            "top_k": top_k, "chunk_size": settings.chunk_size, "chunk_overlap": settings.chunk_overlap,
            "chunk_config_hash": chunk_config_hash(), "prompt_version": prompts.PROMPT_VERSION,
            "prompt_hash": prompts.prompt_hash(), "temperature": 0, "max_tokens": settings.llm_max_tokens,
            "dataset_path": os.path.abspath(dataset.path), "limit": limit, "eval_concurrency": settings.eval_concurrency,
            "retries": len(RETRY_BACKOFF),
        }
        try:
            ragas_version = metadata.version("ragas")
        except metadata.PackageNotFoundError:
            ragas_version = None
        db.add(EvaluationRun(
            id=run_id, status="queued", dataset_name=dataset.name, dataset_hash=dataset.sha256,
            embeddings=json.dumps(embeddings), llms=json.dumps(llms), config=json.dumps(config),
            judge_llm=settings.judge_llm_model, judge_embedding=settings.judge_embedding_model,
            ragas_version=ragas_version,
            corpus_hashes=json.dumps({k: corpus_hash(db, BENCH_CORPUS, k) for k in embeddings}),
            progress_done=0, progress_total=len(items) * len(embeddings) * len(llms),
        ))
        db.commit()
    return run_id


def _generate(item: QAItem, emb: str, llm: str, top_k: int):
    """answer() with up to 2 retries; returns (AnswerResult | None, error | None, attempts)."""
    attempts = 0
    last_error = None
    for attempt in range(len(RETRY_BACKOFF) + 1):
        attempts += 1
        try:
            res = rag_service.answer(item.user_input, emb, llm, top_k=top_k, corpus=BENCH_CORPUS, history=None)
            if not res.generated:
                return None, res.answer, attempts  # no index/chunks: not a score-able answer
            return res, None, attempts
        except (registry.UnknownModelError, registry.ModelNotConfiguredError) as e:
            return None, f"{type(e).__name__}: {e}", attempts
        except Exception as e:
            last_error = f"{type(e).__name__}: {e}"
            if attempt < len(RETRY_BACKOFF):
                time.sleep(RETRY_BACKOFF[attempt])
    return None, last_error, attempts


def _add_row(db: Session, run_id: str, emb: str, llm: str, item: QAItem, **fields) -> None:
    spec_e, spec_l = registry.EMBEDDINGS[emb], registry.LLMS[llm]
    db.add(EvaluationResult(
        run_id=run_id, combo=COMBO_IDS.get((emb, llm)), embedding_key=emb, embedding_model_id=spec_e.model_id,
        llm_key=llm, llm_model_id=spec_l.model_id, question_id=item.id, category=item.category,
        question=item.user_input, reference=item.reference, **fields,
    ))
    run = db.get(EvaluationRun, run_id)
    run.progress_done = (run.progress_done or 0) + 1
    db.commit()


def _score_batch(db: Session, run_id: str, emb: str, llm: str, generated: list, scorer) -> None:
    """Score one combo's answers concurrently (EVAL_CONCURRENCY) and store each row as it finishes."""

    async def main():
        sem = asyncio.Semaphore(max(1, settings.eval_concurrency))

        async def one(item: QAItem, res, attempts: int):
            async with sem:
                try:
                    scores, err = await scorer.ascore(item.user_input, res.answer, res.contexts, item.reference)
                except Exception as e:
                    scores, err = {m: None for m in METRICS}, f"scorer: {type(e).__name__}: {str(e)[:300]}"
            scores = {m: (scores or {}).get(m) for m in METRICS}
            failed = [m for m in METRICS if scores[m] is None]
            if failed and not err:
                err = "no score for: " + ", ".join(failed)
            _add_row(
                db, run_id, emb, llm, item, answer=res.answer, contexts=json.dumps(res.contexts, ensure_ascii=False),
                citations=json.dumps([dataclasses.asdict(s) for s in res.sources], ensure_ascii=False),
                latency_retrieval=res.retrieval_ms, latency_generation=res.generation_ms,
                latency_total=res.total_ms, status="scoring_error" if failed else "ok",
                error=err if failed else None, attempts=attempts, **scores,
            )

        await asyncio.gather(*(one(*g) for g in generated))

    asyncio.run(main())


def execute_run(run_id: str, scorer=None) -> None:
    db = SessionLocal()
    try:
        run = db.get(EvaluationRun, run_id)
        if run is None:
            raise ValueError(f"Unknown run {run_id}")
        run.status = "running"
        run.started_at = _now()
        db.commit()
        try:
            config = json.loads(run.config)
            embeddings, llms = json.loads(run.embeddings), json.loads(run.llms)
            dataset = load_dataset(config["dataset_path"])
            items = dataset.items[: config["limit"]] if config.get("limit") else dataset.items
            scorer = scorer or RagasScorer()
            for emb in embeddings:
                for llm in llms:
                    generated = []
                    for item in items:
                        res, err, attempts = _generate(item, emb, llm, config["top_k"])
                        if res is None:
                            _add_row(db, run_id, emb, llm, item, status="generation_error",
                                     error=(err or "")[:2000], attempts=attempts)
                        else:
                            generated.append((item, res, attempts))
                    if generated:
                        _score_batch(db, run_id, emb, llm, generated, scorer)
            run = db.get(EvaluationRun, run_id)
            run.status = "completed"
        except Exception as e:
            logger.exception("Run %s failed", run_id)
            db.rollback()
            run = db.get(EvaluationRun, run_id)
            run.status = "failed"
            run.error = f"{type(e).__name__}: {e}"[:2000]
        run.finished_at = _now()
        db.commit()
        try:
            export.write_outputs(db, run_id)
        except Exception:
            logger.exception("Writing outputs for run %s failed", run_id)
    finally:
        db.close()


def start_run_in_background(run_id: str) -> threading.Thread:
    thread = threading.Thread(target=execute_run, args=(run_id,), name=f"eval-{run_id[:8]}", daemon=True)
    thread.start()
    return thread


def mark_interrupted(db: Session) -> int:
    runs = db.query(EvaluationRun).filter(EvaluationRun.status.in_(("queued", "running"))).all()
    for run in runs:
        run.status = "interrupted"
        run.finished_at = _now()
        run.error = "Backend restarted while the run was in progress"
    db.commit()
    return len(runs)
