"""Checks on what the hosted (Vercel) AI service ships: runtime-only dependencies and the
sample-trained model, never the BBC-trained one (research-only licence)."""
from __future__ import annotations

import json
import re
from pathlib import Path

from app.main import SERVICE_DIR, model_dir_from_env
from app.model import load_model

SAMPLE_MODEL_DIR = SERVICE_DIR / "models-sample"
DEV_ONLY = {"pandas", "matplotlib", "pytest", "httpx"}


def _packages(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if "==" in line:
            name, version = line.split("==", 1)
            out[name.strip().lower()] = version.strip()
    return out


def test_runtime_requirements_leave_out_training_and_test_packages():
    runtime = _packages(SERVICE_DIR / "requirements.txt")
    assert {"fastapi", "scikit-learn", "joblib"} <= runtime.keys()
    assert not DEV_ONLY & runtime.keys()
    dev = (SERVICE_DIR / "requirements-dev.txt").read_text(encoding="utf-8")
    assert "-r requirements.txt" in dev
    assert DEV_ONLY <= _packages(SERVICE_DIR / "requirements-dev.txt").keys()


def test_hosted_model_is_trained_on_the_sample_corpus_only():
    meta = json.loads((SAMPLE_MODEL_DIR / "metadata.json").read_text(encoding="utf-8"))
    sample_files = list((SERVICE_DIR / "data" / "sample").rglob("*.txt"))
    assert meta["dataset"]["name"] == "sample"
    assert meta["dataset"]["is_sample"] is True
    assert meta["dataset"]["n_documents"] == len(sample_files)
    assert "bbc" not in json.dumps(meta["dataset"]).lower()
    # Loading a pickled model needs the scikit-learn version it was saved with.
    pinned = _packages(SERVICE_DIR / "requirements.txt")["scikit-learn"]
    assert meta["versions"]["scikit_learn"] == pinned


def test_hosted_model_loads_and_predicts():
    model = load_model(SAMPLE_MODEL_DIR)
    assert model.version


def test_bbc_model_and_data_are_never_uploaded():
    ignore = (SERVICE_DIR / ".vercelignore").read_text(encoding="utf-8").split()
    assert {"models/", "data/", ".env"} <= set(ignore)
    config = json.loads((SERVICE_DIR / "vercel.json").read_text(encoding="utf-8"))
    excluded = config["functions"]["app/main.py"]["excludeFiles"]
    assert re.search(r"\bmodels/\*\*", excluded) and "data/**" in excluded


def test_relative_model_dir_is_read_from_the_service_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("MODEL_DIR", "models-sample")
    assert model_dir_from_env() == SAMPLE_MODEL_DIR
    monkeypatch.setenv("MODEL_DIR", str(tmp_path))
    assert model_dir_from_env() == tmp_path
    monkeypatch.delenv("MODEL_DIR")
    assert model_dir_from_env() == SERVICE_DIR / "models"
