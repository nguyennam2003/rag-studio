"""Test harness: env is set before the app is imported; SQLite in-memory + temp dirs."""
import os
import tempfile

_TMP = tempfile.mkdtemp(prefix="ragstudio-test-")
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["ALLOWED_ORIGINS"] = '["http://localhost"]'
os.environ["CHROMA_PERSIST_DIRECTORY"] = os.path.join(_TMP, "chroma")
os.environ["UPLOAD_DIR"] = os.path.join(_TMP, "uploads")
os.environ["ERROR_LOG_DIR"] = os.path.join(_TMP, "logs")
os.environ["OPENROUTER_API_KEY"] = ""
os.environ["OPENAI_API_KEY"] = ""
os.environ["SECRET_KEY"] = "test-secret"
os.environ["RESULTS_DIR"] = os.path.join(_TMP, "results")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402


@pytest.fixture()
def db():
    from app.core.database import Base, engine
    from app import models  # noqa: F401  (register tables)

    Base.metadata.create_all(bind=engine)
    session = sessionmaker(autocommit=False, autoflush=False, bind=engine)()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client():
    from app.main import app

    with TestClient(app) as c:
        yield c


from tests.fakes import fake_models, ds, bench_ready, failing_llm  # noqa: E402,F401
