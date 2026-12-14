import csv
import json
from pathlib import Path

import pytest

from app.core.config import settings
from app.evaluation.corpus import corpus_hash, ingest_corpus
from app.evaluation.dataset import DatasetError, load_dataset
from app.evaluation.export import DETAIL_COLUMNS, summarize
from app.evaluation.runner import (
    COMBO_IDS, CorpusNotReadyError, RunInProgressError, create_run, execute_run, mark_interrupted,
)
from app.models.document import Document
from app.models.evaluation import EvaluationResult, EvaluationRun
from tests.fakes import FakeScorer


def test_dataset_validation_rejects_duplicate_ids(tmp_path):
    p = tmp_path / "d.json"
    item = {"id": "q01", "user_input": "a?", "reference": "b"}
    p.write_text(json.dumps([item, item]))
    with pytest.raises(DatasetError, match="q01"):
        load_dataset(str(p))


def test_dataset_validation_rejects_bad_category_and_empty(tmp_path):
    p = tmp_path / "d.json"
    p.write_text(json.dumps([{"id": "q9", "user_input": "a?", "reference": "b", "category": "x"}]))
    with pytest.raises(DatasetError, match="q9"):
        load_dataset(str(p))
    p.write_text(json.dumps([{"id": "q8", "user_input": " ", "reference": "b"}]))
    with pytest.raises(DatasetError, match="q8"):
        load_dataset(str(p))


def test_real_dataset_loads():
    root = Path(__file__).resolve().parents[2] / "datasets" / "questions.json"
    d = load_dataset(str(root))
    assert len(d.items) == 40 and len(d.sha256) == 64


def test_second_run_rejected(db, bench_ready, ds):
    create_run(db, ds, ["bge-m3"], ["gemini"])
    with pytest.raises(RunInProgressError):
        create_run(db, ds, ["bge-m3"], ["gemini"])


def test_corpus_not_ready_rejected(db, fake_models, ds, monkeypatch):
    from app.services.providers import registry

    monkeypatch.setattr(registry, "is_configured", lambda spec: True)
    with pytest.raises(CorpusNotReadyError):
        create_run(db, ds, ["ada-002"], ["llama3"])


def test_reference_file_missing_from_corpus_rejected(db, bench_ready, tmp_path):
    p = tmp_path / "other.json"
    p.write_text(json.dumps([{"id": "z1", "user_input": "a?", "reference": "b",
                              "reference_sources": [{"filename": "missing.pdf"}]}]))
    with pytest.raises(CorpusNotReadyError, match="missing.pdf"):
        create_run(db, str(p), ["bge-m3"], ["gemini"])


def test_ingest_is_idempotent(db, bench_ready, tmp_path):
    before = db.query(Document).count()
    ids = ingest_corpus(db, str(tmp_path / "corpus"), ["ada-002", "bge-m3", "phobert"])
    assert db.query(Document).count() == before and len(ids) == 1
    assert corpus_hash(db, "bench", "bge-m3") == corpus_hash(db, "bench", "bge-m3")


def test_generation_error_recorded_not_zero(db, bench_ready, failing_llm, ds):
    run_id = create_run(db, ds, ["bge-m3"], ["gemini"])
    execute_run(run_id, scorer=FakeScorer())
    db.expire_all()
    rows = db.query(EvaluationResult).filter_by(run_id=run_id).all()
    assert {r.status for r in rows} == {"generation_error"}
    assert all(r.faithfulness is None for r in rows)
    assert all(r.attempts == 3 and "provider down" in r.error for r in rows)
    run = db.get(EvaluationRun, run_id)
    assert run.status == "completed" and run.progress_done == run.progress_total == 2


def test_scoring_error_keeps_other_metrics(db, bench_ready, ds):
    run_id = create_run(db, ds, ["bge-m3"], ["gemini"])
    execute_run(run_id, scorer=FakeScorer({"context_recall": None, "faithfulness": 0.9}, error="context_recall: boom"))
    db.expire_all()
    rows = db.query(EvaluationResult).filter_by(run_id=run_id).all()
    assert len(rows) == 2 and {r.status for r in rows} == {"scoring_error"}
    assert all(r.context_recall is None and r.faithfulness == 0.9 for r in rows)
    assert all("boom" in r.error for r in rows)


def test_scorer_exception_is_scoring_error(db, bench_ready, ds):
    class Boom:
        async def ascore(self, *a, **k):
            raise RuntimeError("judge down")

    run_id = create_run(db, ds, ["bge-m3"], ["gemini"])
    execute_run(run_id, scorer=Boom())
    db.expire_all()
    rows = db.query(EvaluationResult).filter_by(run_id=run_id).all()
    assert {r.status for r in rows} == {"scoring_error"}
    assert all(r.faithfulness is None for r in rows)


def test_outputs_written(db, bench_ready, ds):
    run_id = create_run(db, ds, ["ada-002", "phobert"], ["llama3"])
    execute_run(run_id, scorer=FakeScorer())
    out = Path(settings.results_dir) / run_id
    assert {"manifest.json", "results.csv", "summary.csv"} <= {p.name for p in out.iterdir()}
    with open(out / "results.csv", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        assert reader.fieldnames == DETAIL_COLUMNS
        rows = list(reader)
    assert len(rows) == 4 and {r["combo"] for r in rows} == {"E01", "E07"}
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["models"]["embeddings"]["ada-002"]["dimension"] == 1536
    assert manifest["models"]["embeddings"]["phobert"]["runtime"] == "local"
    assert "pooling" in manifest["models"]["embeddings"]["phobert"]
    assert manifest["dataset"]["sha256"] and manifest["corpus_hashes"]["ada-002"]
    assert any("ignore the n parameter" in n for n in manifest["notes"])
    summary = list(csv.DictReader(open(out / "summary.csv", encoding="utf-8")))
    assert {(r["combo"], r["category"]) for r in summary} == {
        ("E01", "in_scope"), ("E01", "out_of_scope"), ("E07", "in_scope"), ("E07", "out_of_scope")}


def test_summarize_ignores_none_and_counts_refusal():
    rows = [
        {"combo": "E01", "embedding": "a", "llm": "l", "category": "in_scope", "status": "ok",
         "answer": "x", "faithfulness": 1.0},
        {"combo": "E01", "embedding": "a", "llm": "l", "category": "in_scope", "status": "generation_error",
         "answer": None, "faithfulness": None},
        {"combo": "E01", "embedding": "a", "llm": "l", "category": "in_scope", "status": "scoring_error",
         "answer": "Không tìm thấy thông tin này trong tài liệu.", "faithfulness": 0.0},
    ]
    s = summarize(rows)[0]
    assert (s["n_total"], s["n_valid"], s["n_errors"]) == (3, 1, 2)
    assert s["faithfulness"] == 0.5 and s["refusal_rate"] == 0.5


def test_combo_ids():
    assert COMBO_IDS[("phobert", "gemini")] == "E09"
    assert len(COMBO_IDS) == 9


def test_mark_interrupted(db):
    db.add(EvaluationRun(id="r1", status="running"))
    db.add(EvaluationRun(id="r2", status="completed"))
    db.commit()
    assert mark_interrupted(db) == 1
    db.expire_all()
    assert db.get(EvaluationRun, "r1").status == "interrupted"
    assert db.get(EvaluationRun, "r2").status == "completed"


def test_startup_marks_interrupted(client, db):
    # app already started once; a second startup (restart) must flip stale runs
    from fastapi.testclient import TestClient
    from app.main import app

    db.add(EvaluationRun(id="r3", status="running"))
    db.commit()
    with TestClient(app):
        pass
    db.expire_all()
    assert db.get(EvaluationRun, "r3").status == "interrupted"
