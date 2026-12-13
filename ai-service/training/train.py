"""Train the category classifier (docs/06 §1, §6).

TF-IDF (word 1-2-grams, sublinear tf, English stop words) -> Logistic Regression.
Stratified 80/20 split (seed 42); 5-fold CV on the training split chooses C and the
n-gram range; the best pipeline (fitted on the training split, so the held-out test
score describes exactly the saved model) is written to models/.

Confidence (M9): plain Logistic Regression on TF-IDF is under-confident (a 0.45 top
probability is right far more than 45 % of the time), so the saved model wraps the
chosen pipeline in a sigmoid (Platt) calibration fitted on 5-fold out-of-fold scores
(`CalibratedClassifierCV(ensemble=False)`: one LR on the whole training split, so the
predicted labels are the same as plain LR). The low-confidence threshold is then
chosen from out-of-fold *calibrated* probabilities on the training split (never the
test split): the smallest value on a 0.05 grid at which suggestions at or above it are
at least 99 % accurate. It is saved in metadata.json as
`confidence.recommended_threshold` and reported by evaluate.py.

Uses data/bbc/ when present, else the bundled sample corpus in data/sample/.

    python training/train.py                 # auto-select dataset
    python training/train.py --data data/bbc # explicit folder
"""
from __future__ import annotations

import argparse
import inspect
import json
import platform
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import corpus as C  # noqa: E402  (also puts ai-service/ on sys.path)

import joblib
import numpy as np
import sklearn
from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import GridSearchCV, StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline

from app.model import CLASSIFIER_FILE, METADATA_FILE, TAG_DF_FILE
from app.text import tag_terms

# Search space (docs/06 §6): inverse regularisation strength C and n-gram range.
PARAM_GRID = {
    "C": [1.0, 10.0, 100.0],
    "ngram_range": [(1, 1), (1, 2)],
}
CV_FOLDS = 5

# Low-confidence threshold selection (see module docstring).
TARGET_ACCURACY = 0.99
THRESHOLD_GRID = [round(0.30 + 0.05 * i, 2) for i in range(13)]  # 0.30 .. 0.90
FALLBACK_THRESHOLD = 0.45  # docs/06 §2 starting value, used only if no grid value qualifies

# scikit-learn >= 1.10 deprecates LogisticRegression(C=...) in favour of alpha = 1 / C.
_USES_ALPHA = "alpha" in inspect.signature(LogisticRegression).parameters


def _reg(C_value: float) -> dict:
    return {"alpha": 1.0 / C_value} if _USES_ALPHA else {"C": C_value}


def build_pipeline(C_value: float = 10.0, ngram_range=(1, 2)) -> Pipeline:
    return Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=tuple(ngram_range), sublinear_tf=True,
                                  stop_words="english", lowercase=True)),
        ("clf", LogisticRegression(max_iter=2000, random_state=C.SEED, **_reg(C_value))),
    ])


def _sk_grid(grid: dict) -> dict:
    key = "clf__alpha" if _USES_ALPHA else "clf__C"
    return {key: [_reg(c)[key[5:]] for c in grid["C"]],
            "tfidf__ngram_range": [tuple(n) for n in grid["ngram_range"]]}


def _best_C(best_params: dict) -> float:
    return round(1.0 / best_params["clf__alpha"], 6) if _USES_ALPHA else best_params["clf__C"]


def _folds() -> StratifiedKFold:
    return StratifiedKFold(n_splits=CV_FOLDS, shuffle=True, random_state=C.SEED)


def calibrated(pipeline: Pipeline) -> CalibratedClassifierCV:
    """Sigmoid calibration on out-of-fold scores; one final LR fitted on all the data."""
    return CalibratedClassifierCV(pipeline, method="sigmoid", cv=_folds(), ensemble=False)


def expected_calibration_error(probs: np.ndarray, y, classes, bins: int = 10) -> float:
    """Weighted gap between top-label confidence and accuracy, over 10 equal-width bins."""
    conf = probs.max(axis=1)
    correct = np.asarray(classes)[probs.argmax(axis=1)] == np.asarray(y)
    edges = np.linspace(0.0, 1.0, bins + 1)
    ece = 0.0
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (conf > lo) & (conf <= hi)
        if m.any():
            ece += m.mean() * abs(correct[m].mean() - conf[m].mean())
    return float(ece)


def threshold_table(probs: np.ndarray, y, classes) -> list[dict]:
    """Coverage and accuracy of the suggestions a threshold would keep, per grid value."""
    conf = probs.max(axis=1)
    correct = np.asarray(classes)[probs.argmax(axis=1)] == np.asarray(y)
    rows = []
    for t in THRESHOLD_GRID:
        kept = conf >= t
        rows.append({
            "threshold": t,
            "coverage": round(float(kept.mean()), 4),
            "accuracy_kept": round(float(correct[kept].mean()), 4) if kept.any() else None,
            "accuracy_flagged": round(float(correct[~kept].mean()), 4) if (~kept).any() else None,
            "n_flagged": int((~kept).sum()),
        })
    return rows


def choose_threshold(table: list[dict], target: float = TARGET_ACCURACY) -> float:
    for row in table:
        if row["accuracy_kept"] is not None and row["accuracy_kept"] >= target:
            return row["threshold"]
    return FALLBACK_THRESHOLD


def confidence_analysis(best: Pipeline, X_train, y_train) -> dict:
    """Out-of-fold (training split only) probabilities before and after calibration."""
    classes = np.unique(y_train)
    raw = cross_val_predict(clone(best), X_train, y_train, cv=_folds(), method="predict_proba")
    cal = cross_val_predict(calibrated(clone(best)), X_train, y_train, cv=_folds(),
                            method="predict_proba")
    table = threshold_table(cal, y_train, classes)
    return {
        "calibration": "sigmoid (Platt), CalibratedClassifierCV(cv=5, ensemble=False)",
        "selection_data": "5-fold out-of-fold predictions on the training split",
        "rule": f"smallest threshold on a 0.05 grid whose kept suggestions are >= {TARGET_ACCURACY:.0%} accurate",
        "target_accuracy": TARGET_ACCURACY,
        "recommended_threshold": choose_threshold(table),
        "ece_uncalibrated_oof": round(expected_calibration_error(raw, y_train, classes), 4),
        "ece_calibrated_oof": round(expected_calibration_error(cal, y_train, classes), 4),
        "uncalibrated_table": threshold_table(raw, y_train, classes),
        "table": table,
    }


def tag_document_frequencies(texts: list[str]) -> dict:
    """Document frequency per uni/bi-gram, used by app/tags.py for IDF. Terms seen once are dropped."""
    analyze = tag_terms
    df: Counter[str] = Counter()
    for t in texts:
        df.update(set(analyze(t)))
    return {"n_docs": len(texts), "df": {k: v for k, v in df.items() if v >= 2}}


def train(corpus: C.Corpus, model_dir: Path, param_grid: dict | None = None,
          verbose: int = 0) -> dict:
    X_train, X_test, y_train, y_test = C.split(corpus)
    grid = GridSearchCV(
        build_pipeline(),
        _sk_grid(param_grid or PARAM_GRID),
        cv=StratifiedKFold(n_splits=CV_FOLDS, shuffle=True, random_state=C.SEED),
        scoring="f1_macro",
        n_jobs=1,
        verbose=verbose,
    )
    grid.fit(X_train, y_train)
    confidence = confidence_analysis(grid.best_estimator_, X_train, y_train)
    model = calibrated(clone(grid.best_estimator_)).fit(X_train, y_train)
    pred = model.predict(X_test)
    test_probs = model.predict_proba(X_test)
    confidence["ece_calibrated_test"] = round(
        expected_calibration_error(test_probs, y_test, model.classes_), 4)

    now = datetime.now(timezone.utc)
    params = {
        "C": _best_C(grid.best_params_),
        "ngram_range": list(grid.best_params_["tfidf__ngram_range"]),
        "sublinear_tf": True,
        "stop_words": "english",
    }
    metadata = {
        "model_version": f"tfidf-lr-cal-{now:%Y.%m}",
        "trained_at": now.isoformat(timespec="seconds"),
        "dataset": {
            "name": corpus.name,
            "description": C.dataset_description(corpus),
            "is_sample": corpus.is_sample,
            "n_documents": len(corpus.texts),
            "n_train": len(X_train),
            "n_test": len(X_test),
        },
        "labels": [str(c) for c in model.classes_],
        "params": params,
        "split": {"test_size": C.TEST_SIZE, "stratified": True, "random_state": C.SEED},
        "cv": {"folds": CV_FOLDS, "grid": {"C": (param_grid or PARAM_GRID)["C"],
                                            "ngram_range": [list(n) for n in (param_grid or PARAM_GRID)["ngram_range"]]}, "scoring": "f1_macro", "best_score": round(grid.best_score_, 4)},
        "test": {
            "accuracy": round(accuracy_score(y_test, pred), 4),
            "macro_f1": round(f1_score(y_test, pred, average="macro"), 4),
        },
        "confidence": confidence,
        "versions": {"python": platform.python_version(), "scikit_learn": sklearn.__version__},
    }

    model_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, model_dir / CLASSIFIER_FILE)
    joblib.dump(tag_document_frequencies(corpus.texts), model_dir / TAG_DF_FILE)
    (model_dir / METADATA_FILE).write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return metadata


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, help="corpus folder (default: data/bbc if present, else data/sample)")
    ap.add_argument("--out", type=Path, default=C.MODELS_DIR, help="model output folder")
    args = ap.parse_args(argv)

    corpus = C.load_corpus(args.data)
    print(f"Dataset: {C.dataset_description(corpus)} - {len(corpus.texts)} documents, "
          f"{len(set(corpus.labels))} labels")
    if corpus.is_sample:
        print("NOTE: training on the small sample corpus. Download the BBC dataset for the real model "
              "(see data/README.md).")
    meta = train(corpus, args.out, verbose=1)
    print(json.dumps({k: meta[k] for k in ("model_version", "params", "cv", "test")}, indent=2))
    conf = meta["confidence"]
    print(f"Calibration ECE (out-of-fold): {conf['ece_uncalibrated_oof']} -> {conf['ece_calibrated_oof']}; "
          f"recommended low-confidence threshold: {conf['recommended_threshold']}")
    print(f"Saved {args.out / CLASSIFIER_FILE} and {args.out / METADATA_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
