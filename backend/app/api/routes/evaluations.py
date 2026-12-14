"""Evaluation API: datasets, runs, results, CSV export, corpus ingest."""
import json
import logging
import threading
from pathlib import Path
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ...core.config import settings
from ...core.database import SessionLocal, get_db
from ...evaluation import export
from ...evaluation.corpus import ingest_corpus
from ...evaluation.dataset import DatasetError, load_dataset
from ...evaluation.runner import (
    CorpusNotReadyError, RunInProgressError, create_run, start_run_in_background,
)
from ...models.evaluation import EvaluationRun
from ...services.providers import registry

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/evaluations", tags=["evaluations"])

_ingest_lock = threading.Lock()


class RunRequest(BaseModel):
    dataset: str
    embeddings: List[str]
    llms: List[str]
    limit: Optional[int] = None
    top_k: int = 5


def _datasets_root() -> Path:
    return Path(settings.datasets_dir).resolve()


def _resolve_dataset(name: str) -> Path:
    """Accept only a bare *.json file name that lives directly inside datasets_dir."""
    if not name or name != Path(name).name or name in (".", "..") or "\\" in name or not name.endswith(".json"):
        raise HTTPException(status_code=400, detail="Dataset must be a *.json file name inside the datasets directory")
    root = _datasets_root()
    path = (root / name).resolve()
    if path.parent != root or not path.is_file():
        raise HTTPException(status_code=400, detail=f"Dataset not found: {name}")
    return path


def _run_dict(run: EvaluationRun) -> dict:
    return {
        "id": run.id, "status": run.status, "progress_done": run.progress_done,
        "progress_total": run.progress_total, "error": run.error,
        "config": json.loads(run.config or "{}"),
        "dataset": run.dataset_name,
        "embeddings": json.loads(run.embeddings or "[]"), "llms": json.loads(run.llms or "[]"),
        "created_at": run.created_at, "started_at": run.started_at, "finished_at": run.finished_at,
    }


def _get_run(db: Session, run_id: str) -> EvaluationRun:
    run = db.get(EvaluationRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return run


@router.get("/datasets")
def list_datasets():
    out = []
    root = _datasets_root()
    if root.is_dir():
        for p in sorted(root.glob("*.json")):
            if not p.is_file():
                continue
            try:
                ds = load_dataset(str(p))
            except DatasetError as e:
                logger.warning("Skipping invalid dataset %s: %s", p.name, e)
                continue
            out.append({"name": p.name, "path": p.name, "items": len(ds.items), "sha256": ds.sha256})
    return out


@router.post("/")
def start_run(req: RunRequest, db: Session = Depends(get_db)):
    path = _resolve_dataset(req.dataset)
    try:
        run_id = create_run(db, str(path), req.embeddings, req.llms, limit=req.limit, top_k=req.top_k)
    except RunInProgressError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except (CorpusNotReadyError, DatasetError, registry.UnknownModelError,
            registry.ModelNotConfiguredError, ValueError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    start_run_in_background(run_id)
    return {"run_id": run_id}


def _ingest_job(embedding_keys: List[str]) -> None:
    try:
        db = SessionLocal()
        try:
            ingest_corpus(db, str(_datasets_root() / "corpus"), embedding_keys)
        finally:
            db.close()
    except Exception:
        logger.exception("Corpus ingest failed")
    finally:
        _ingest_lock.release()


@router.post("/ingest", status_code=202)
def ingest():
    keys = [k for k, s in registry.EMBEDDINGS.items() if registry.is_configured(s)]
    if not keys:
        raise HTTPException(status_code=400, detail="No embedding model is configured")
    if not _ingest_lock.acquire(blocking=False):
        return {"status": "already_running", "embeddings": keys}
    threading.Thread(target=_ingest_job, args=(keys,), name="eval-ingest", daemon=True).start()
    return {"status": "started", "embeddings": keys}


@router.get("/")
def list_runs(db: Session = Depends(get_db)):
    runs = db.query(EvaluationRun).order_by(EvaluationRun.created_at.desc(), EvaluationRun.id.desc()).all()
    return [_run_dict(r) for r in runs]


@router.get("/{run_id}")
def get_run(run_id: str, db: Session = Depends(get_db)):
    run = _get_run(db, run_id)
    body = _run_dict(run)
    body["summary"] = export.summarize(export.result_rows(db, run_id))
    return body


@router.get("/{run_id}/results")
def get_results(run_id: str, embedding: Optional[str] = None, llm: Optional[str] = None,
                db: Session = Depends(get_db)):
    _get_run(db, run_id)
    rows = export.result_rows(db, run_id)
    if embedding:
        rows = [r for r in rows if r["embedding"] == embedding]
    if llm:
        rows = [r for r in rows if r["llm"] == llm]
    return rows


@router.get("/{run_id}/export")
def export_csv(run_id: str, kind: Literal["detail", "summary"] = Query("detail"),
               db: Session = Depends(get_db)):
    _get_run(db, run_id)
    text = export.detail_csv(db, run_id) if kind == "detail" else export.summary_csv(db, run_id)
    return Response(
        content=text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename={run_id}_{kind}.csv"},
    )
