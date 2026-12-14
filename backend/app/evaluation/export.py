"""CSV + manifest output for evaluation runs."""
import csv
import io
import json
import os
import platform
import subprocess
from importlib import metadata
from pathlib import Path
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from ..core.config import settings
from ..models.evaluation import EvaluationResult, EvaluationRun
from ..services.prompts import REFUSAL_TEXT
from .scoring import METRICS

DETAIL_COLUMNS = [
    "run_id", "combo", "embedding", "embedding_model_id", "llm", "llm_model_id", "question_id", "category",
    "user_input", "reference", "answer", "contexts", "citations", "retrieval_ms", "generation_ms", "total_ms",
    "faithfulness", "answer_relevancy", "context_precision", "context_recall", "status", "error", "attempts",
]

SUMMARY_COLUMNS = [
    "run_id", "combo", "embedding", "llm", "category", "n_total", "n_valid", "n_errors",
    *METRICS, "mean_retrieval_ms", "mean_generation_ms", "mean_total_ms", "refusal_rate",
]


def _row_dict(r: EvaluationResult) -> Dict:
    return {
        "run_id": r.run_id, "combo": r.combo, "embedding": r.embedding_key,
        "embedding_model_id": r.embedding_model_id, "llm": r.llm_key, "llm_model_id": r.llm_model_id,
        "question_id": r.question_id, "category": r.category, "user_input": r.question,
        "reference": r.reference, "answer": r.answer, "contexts": r.contexts, "citations": r.citations,
        "retrieval_ms": r.latency_retrieval, "generation_ms": r.latency_generation, "total_ms": r.latency_total,
        "faithfulness": r.faithfulness, "answer_relevancy": r.answer_relevancy,
        "context_precision": r.context_precision, "context_recall": r.context_recall,
        "status": r.status, "error": r.error, "attempts": r.attempts,
    }


def result_rows(db: Session, run_id: str) -> List[Dict]:
    rows = db.query(EvaluationResult).filter(EvaluationResult.run_id == run_id).order_by(EvaluationResult.id).all()
    return [_row_dict(r) for r in rows]


def _mean(values) -> Optional[float]:
    vals = [v for v in values if v is not None]
    return sum(vals) / len(vals) if vals else None


def summarize(rows: List[Dict]) -> List[Dict]:
    """One line per (combo, category): metric means over non-None values (errors never count as 0)."""
    groups: Dict[tuple, List[Dict]] = {}
    for r in rows:
        groups.setdefault((r.get("combo"), r.get("embedding"), r.get("llm"), r.get("category")), []).append(r)
    out = []
    for (combo, emb, llm, category), items in sorted(groups.items(), key=lambda kv: tuple(str(x) for x in kv[0])):
        n_valid = sum(1 for r in items if r.get("status") == "ok")
        answered = [r for r in items if r.get("answer")]
        line = {
            "run_id": items[0].get("run_id"), "combo": combo, "embedding": emb, "llm": llm, "category": category,
            "n_total": len(items), "n_valid": n_valid, "n_errors": len(items) - n_valid,
        }
        for m in METRICS:
            line[m] = _mean(r.get(m) for r in items)
        line["mean_retrieval_ms"] = _mean(r.get("retrieval_ms") for r in items)
        line["mean_generation_ms"] = _mean(r.get("generation_ms") for r in items)
        line["mean_total_ms"] = _mean(r.get("total_ms") for r in items)
        line["refusal_rate"] = (
            sum(1 for r in answered if REFUSAL_TEXT in r["answer"]) / len(answered) if answered else None
        )
        out.append(line)
    return out


def _csv(columns: List[str], rows: List[Dict]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=columns, extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    for r in rows:
        writer.writerow({c: ("" if r.get(c) is None else r.get(c)) for c in columns})
    return buf.getvalue()


def detail_csv(db: Session, run_id: str) -> str:
    return _csv(DETAIL_COLUMNS, result_rows(db, run_id))


def summary_csv(db: Session, run_id: str) -> str:
    return _csv(SUMMARY_COLUMNS, summarize(result_rows(db, run_id)))


def _version(pkg: str) -> Optional[str]:
    try:
        return metadata.version(pkg)
    except metadata.PackageNotFoundError:
        return None


def _git_sha() -> str:
    sha = os.environ.get("GIT_SHA")
    if sha:
        return sha
    try:
        return subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=Path(__file__).resolve().parent,
            capture_output=True, text=True, timeout=5, check=True,
        ).stdout.strip() or "unknown"
    except Exception:
        return "unknown"


def _ram_gb() -> Optional[float]:
    try:
        return round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 1024 ** 3, 1)
    except (ValueError, OSError, AttributeError):
        return None


def _phobert_info() -> Dict:
    """Pooling / truncation of the PhoBERT instance used in this process (never forces a model load)."""
    from ..services.providers import registry

    inst = registry._cache.get("emb:phobert")
    if inst is None or getattr(inst, "_model", None) is None:
        return {"pooling": "unknown (model not loaded in this process)", "truncated_count": None}
    return {"pooling": inst.pooling, "truncated_count": inst.truncated_count,
            "max_seq_length": getattr(inst, "_model").max_seq_length}


def build_manifest(db: Session, run: EvaluationRun) -> Dict:
    from ..services.providers import registry

    embeddings = json.loads(run.embeddings or "[]")
    llms = json.loads(run.llms or "[]")
    config = json.loads(run.config or "{}")

    def spec(table, key):
        s = table.get(key)
        return None if s is None else {
            "model_id": s.model_id, "dimension": s.dimension, "runtime": s.runtime,
        }

    models = {"embeddings": {k: spec(registry.EMBEDDINGS, k) for k in embeddings},
              "llms": {k: spec(registry.LLMS, k) for k in llms}}
    if "phobert" in embeddings:
        models["embeddings"]["phobert"].update({"normalization": "L2", **_phobert_info()})
    for k in embeddings:
        if k != "phobert":
            models["embeddings"][k]["normalization"] = "provider default"
    return {
        "run": {
            "run_id": run.id, "status": run.status, "error": run.error,
            "created_at": str(run.created_at), "started_at": str(run.started_at), "finished_at": str(run.finished_at),
            "progress_done": run.progress_done, "progress_total": run.progress_total,
        },
        "git_sha": _git_sha(),
        "dataset": {"name": run.dataset_name, "sha256": run.dataset_hash, "path": config.get("dataset_path"),
                    "limit": config.get("limit")},
        "corpus_hashes": json.loads(run.corpus_hashes or "{}"),
        "config": config,
        "models": models,
        "judge": {"llm": run.judge_llm, "embedding": run.judge_embedding},
        "versions": {"ragas": run.ragas_version, "langchain-core": _version("langchain-core"),
                     "chromadb": _version("chromadb"), "python": platform.python_version()},
        "hardware": {"platform": platform.platform(), "cpu_count": os.cpu_count(), "ram_gb": _ram_gb()},
        "notes": [
            "OpenRouter may ignore the n parameter, so Ragas Answer Relevancy may use only 1 generated "
            "question per sample instead of 3.",
            "Errors are stored as null with status generation_error/scoring_error, never as 0.",
            "Latency covers retrieval + generation only; Ragas scoring time is excluded.",
        ],
    }


def write_outputs(db: Session, run_id: str) -> Path:
    run = db.get(EvaluationRun, run_id)
    if run is None:
        raise ValueError(f"Unknown run {run_id}")
    out = Path(settings.results_dir) / run_id
    out.mkdir(parents=True, exist_ok=True)
    rows = result_rows(db, run_id)
    (out / "results.csv").write_text(_csv(DETAIL_COLUMNS, rows), encoding="utf-8")
    (out / "summary.csv").write_text(_csv(SUMMARY_COLUMNS, summarize(rows)), encoding="utf-8")
    (out / "manifest.json").write_text(
        json.dumps(build_manifest(db, run), ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    return out
