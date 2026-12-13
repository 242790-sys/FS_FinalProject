"""Load the trained category pipeline and predict probabilities."""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import joblib

from .text import combine

CLASSIFIER_FILE = "classifier.joblib"
METADATA_FILE = "metadata.json"
TAG_DF_FILE = "tag_df.joblib"


class ModelNotFoundError(RuntimeError):
    pass


@dataclass
class CategoryModel:
    pipeline: object
    metadata: dict

    @property
    def version(self) -> str:
        return self.metadata.get("model_version", "unknown")

    @property
    def recommended_threshold(self) -> float | None:
        """Low-confidence threshold chosen on validation data by train.py (None for old models)."""
        value = self.metadata.get("confidence", {}).get("recommended_threshold")
        return float(value) if value is not None else None

    @property
    def labels(self) -> list[str]:
        return [str(c) for c in self.pipeline.classes_]

    def predict(self, title: str, text: str) -> list[tuple[str, float]]:
        """All labels with probabilities, highest first. Probabilities sum to 1."""
        probs = self.pipeline.predict_proba([combine(title, text)])[0]
        pairs = [(label, float(p)) for label, p in zip(self.labels, probs)]
        return sorted(pairs, key=lambda x: x[1], reverse=True)


def load_model(model_dir: Path) -> CategoryModel:
    clf_path = model_dir / CLASSIFIER_FILE
    meta_path = model_dir / METADATA_FILE
    if not clf_path.exists() or not meta_path.exists():
        raise ModelNotFoundError(
            f"No trained model in {model_dir} (need {CLASSIFIER_FILE} and {METADATA_FILE}). "
            "Run `python training/train.py` from the ai-service folder first."
        )
    pipeline = joblib.load(clf_path)
    metadata = json.loads(meta_path.read_text(encoding="utf-8"))
    return CategoryModel(pipeline=pipeline, metadata=metadata)


def load_tag_df(model_dir: Path) -> tuple[int, dict[str, int]]:
    """Document frequencies of terms in the training corpus, saved by train.py."""
    path = model_dir / TAG_DF_FILE
    if not path.exists():
        return 0, {}
    data = joblib.load(path)
    return int(data["n_docs"]), dict(data["df"])
