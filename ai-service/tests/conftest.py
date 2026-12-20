"""Test fixtures: train a small model on the bundled sample corpus into a temp folder,
so the tests never depend on (or overwrite) models/ and never need the BBC dataset."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "training"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

TOKEN = "test-internal-token"


@pytest.fixture(autouse=True)
def no_real_provider(monkeypatch):
    """Importing the app loads .env, so drop the developer's key: tests never call Groq."""
    import app.main  # noqa: F401

    for name in ("GROQ_API_KEY", "GROQ_MODEL", "SUMMARY_PROVIDER"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture(scope="session")
def model_dir(tmp_path_factory) -> Path:
    import corpus
    from train import train

    out = tmp_path_factory.mktemp("models")
    train(corpus.load_folder(corpus.SAMPLE_DIR, "sample"), out,
          param_grid={"C": [10.0], "ngram_range": [(1, 2)]})
    return out


@pytest.fixture()
def client(model_dir, monkeypatch):
    from fastapi.testclient import TestClient

    monkeypatch.setenv("MODEL_DIR", str(model_dir))
    monkeypatch.setenv("AI_SERVICE_TOKEN", TOKEN)
    from app.main import app

    with TestClient(app) as c:  # runs the lifespan: fresh, empty index per test
        yield c


@pytest.fixture()
def auth() -> dict[str, str]:
    return {"X-Internal-Token": TOKEN}
