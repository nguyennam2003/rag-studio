"""CLI: python -m app.evaluation.cli --dataset datasets/questions.json --embeddings ada-002 --llms llama3 [--limit N] [--ingest]"""
import argparse
import sys
from pathlib import Path

from ..core.config import settings
from ..core.database import SessionLocal
from ..models.evaluation import EvaluationRun
from . import export
from .corpus import ingest_corpus
from .runner import create_run, execute_run


def _fmt(v):
    return "-" if v is None else (f"{v:.3f}" if isinstance(v, float) else str(v))


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.evaluation.cli")
    p.add_argument("--dataset", required=True)
    p.add_argument("--embeddings", required=True, help="comma-separated: ada-002,bge-m3,phobert")
    p.add_argument("--llms", required=True, help="comma-separated: llama3,mistral,gemini")
    p.add_argument("--limit", type=int, default=None)
    p.add_argument("--top-k", type=int, default=5)
    p.add_argument("--ingest", action="store_true", help="ingest datasets/corpus into corpus 'bench' first")
    args = p.parse_args(argv)
    embeddings = [s.strip() for s in args.embeddings.split(",") if s.strip()]
    llms = [s.strip() for s in args.llms.split(",") if s.strip()]

    db = SessionLocal()
    try:
        if args.ingest:
            ids = ingest_corpus(db, str(Path(settings.datasets_dir) / "corpus"), embeddings)
            print(f"Ingested/verified {len(ids)} documents in corpus 'bench'")
        run_id = create_run(db, args.dataset, embeddings, llms, limit=args.limit, top_k=args.top_k)
        print(f"Run {run_id} started")
        execute_run(run_id)
        db.expire_all()
        run = db.get(EvaluationRun, run_id)
        print(f"Status: {run.status}  progress {run.progress_done}/{run.progress_total}")
        if run.error:
            print(f"Error: {run.error}")
        print(f"Results: {Path(settings.results_dir) / run_id}")
        cols = ["combo", "category", "n_valid", "n_total", "faithfulness", "answer_relevancy",
                "context_precision", "context_recall", "mean_total_ms", "refusal_rate"]
        print("\t".join(cols))
        for line in export.summarize(export.result_rows(db, run_id)):
            print("\t".join(_fmt(line[c]) for c in cols))
        return 1 if run.status == "failed" else 0
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
