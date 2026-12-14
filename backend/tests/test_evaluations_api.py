import json
import threading

import pytest

from app.core.config import settings
from app.evaluation import runner
from app.evaluation.runner import execute_run
from tests.fakes import FakeScorer

API = "/api/v1/evaluations"


@pytest.fixture()
def datasets_dir(tmp_path, ds, monkeypatch):
    d = tmp_path / "datasets"
    d.mkdir()
    (d / "questions.json").write_text(open(ds, encoding="utf-8").read(), encoding="utf-8")
    monkeypatch.setattr(settings, "datasets_dir", str(d))
    return d


@pytest.fixture()
def payload():
    return {"dataset": "questions.json", "embeddings": ["ada-002"], "llms": ["llama3"]}


@pytest.fixture()
def no_bg(monkeypatch):
    from app.api.routes import evaluations
    monkeypatch.setattr(evaluations, "start_run_in_background", lambda run_id: None)


@pytest.fixture()
def finished_run(client, db, bench_ready, datasets_dir, payload, monkeypatch):
    from app.evaluation.runner import create_run
    run_id = create_run(db, str(datasets_dir / "questions.json"), ["ada-002"], ["llama3"])
    execute_run(run_id, scorer=FakeScorer())
    return run_id


def test_list_datasets(client, datasets_dir):
    r = client.get(f"{API}/datasets")
    assert r.status_code == 200
    (d,) = r.json()
    assert d["name"] == "questions.json" and d["items"] == 2 and len(d["sha256"]) == 64


def test_conflict_when_running(client, bench_ready, datasets_dir, payload, no_bg):
    r = client.post(f"{API}/", json=payload)
    assert r.status_code == 200 and "run_id" in r.json()
    assert client.post(f"{API}/", json=payload).status_code == 409


@pytest.mark.parametrize("name", ["../questions.json", "/etc/passwd", "sub/questions.json", "missing.json"])
def test_dataset_path_traversal_rejected(client, bench_ready, datasets_dir, payload, no_bg, name):
    payload["dataset"] = name
    assert client.post(f"{API}/", json=payload).status_code == 400


def test_bad_model_and_empty_corpus_400(client, bench_ready, datasets_dir, payload, no_bg):
    payload["llms"] = ["nope"]
    r = client.post(f"{API}/", json=payload)
    assert r.status_code == 400 and "nope" in r.json()["detail"]


def test_corpus_not_ready_400(client, db, fake_models, datasets_dir, payload, no_bg, monkeypatch):
    from app.services.providers import registry
    monkeypatch.setattr(registry, "is_configured", lambda spec: True)
    assert client.post(f"{API}/", json=payload).status_code == 400


def test_run_detail_list_results(client, finished_run):
    r = client.get(f"{API}/{finished_run}")
    body = r.json()
    assert body["status"] == "completed" and body["progress_done"] == body["progress_total"] == 2
    assert body["config"]["top_k"] == 5
    assert {s["category"] for s in body["summary"]} == {"in_scope", "out_of_scope"}
    assert client.get(f"{API}/").json()[0]["id"] == finished_run
    rows = client.get(f"{API}/{finished_run}/results?embedding=ada-002&llm=llama3").json()
    assert len(rows) == 2
    assert client.get(f"{API}/{finished_run}/results?llm=mistral").json() == []
    assert client.get(f"{API}/nope").status_code == 404


def test_export_csv_headers(client, finished_run):
    r = client.get(f"{API}/{finished_run}/export?kind=detail")
    assert r.headers["content-type"].startswith("text/csv")
    assert r.headers["content-disposition"] == f"attachment; filename={finished_run}_detail.csv"
    assert r.text.splitlines()[0].split(",")[:3] == ["run_id", "combo", "embedding"]
    s = client.get(f"{API}/{finished_run}/export?kind=summary")
    assert s.status_code == 200 and "refusal_rate" in s.text.splitlines()[0]
    assert client.get(f"{API}/{finished_run}/export?kind=bogus").status_code == 422


def test_ingest_returns_202(client, monkeypatch):
    from app.api.routes import evaluations
    called = threading.Event()
    monkeypatch.setattr(evaluations, "_ingest_job", lambda keys: called.set())
    r = client.post(f"{API}/ingest")
    assert r.status_code == 202
    assert called.wait(2)
