"""Evaluate the classifier against baselines (docs/06 §6).

Same stratified 80/20 split (seed 42) as train.py. Compares majority class, Multinomial
Naive Bayes, the chosen Logistic Regression and a Linear SVM on accuracy and macro
precision / recall / F1; writes a per-class report and the 10 highest-weighted terms
per class for the chosen model, plus a confusion matrix image.

Outputs: reports/evaluation.md, reports/confusion_matrix.png, reports/metrics.csv

    python training/evaluate.py
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import corpus as C  # noqa: E402  (also puts ai-service/ on sys.path)

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.dummy import DummyClassifier  # noqa: E402
from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: E402
from sklearn.metrics import (ConfusionMatrixDisplay, accuracy_score, classification_report,  # noqa: E402
                             confusion_matrix, precision_recall_fscore_support)
from sklearn.naive_bayes import MultinomialNB  # noqa: E402
from sklearn.pipeline import Pipeline  # noqa: E402
from sklearn.svm import LinearSVC  # noqa: E402

from app.model import METADATA_FILE  # noqa: E402
from train import PARAM_GRID, build_pipeline, calibrated, expected_calibration_error, train  # noqa: E402


def features(ngram_range) -> TfidfVectorizer:
    return TfidfVectorizer(ngram_range=ngram_range, sublinear_tf=True, stop_words="english")


def chosen_metadata(corpus: C.Corpus, model_dir: Path) -> dict:
    """Reuse what train.py chose for this dataset; otherwise run the same training first."""
    meta_path = model_dir / METADATA_FILE
    if meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if meta.get("dataset", {}).get("name") == corpus.name and \
                meta["dataset"].get("n_documents") == len(corpus.texts) and "confidence" in meta:
            return meta
    print("No matching models/metadata.json - running training first.")
    return train(corpus, model_dir, PARAM_GRID)


def scores(y_true, y_pred) -> dict:
    p, r, f, _ = precision_recall_fscore_support(y_true, y_pred, average="macro", zero_division=0)
    return {"accuracy": accuracy_score(y_true, y_pred), "macro_precision": p,
            "macro_recall": r, "macro_f1": f}


def top_terms(pipe: Pipeline, n: int = 10) -> dict[str, list[str]]:
    names = pipe.named_steps["tfidf"].get_feature_names_out()
    coef = pipe.named_steps["clf"].coef_
    return {str(label): [names[i] for i in np.argsort(-coef[k])[:n]]
            for k, label in enumerate(pipe.classes_)}


def save_confusion_matrix(y_true, y_pred, labels, path: Path, title: str) -> np.ndarray:
    cm = confusion_matrix(y_true, y_pred, labels=labels)
    fig, ax = plt.subplots(figsize=(6.4, 5.4), dpi=150)
    ConfusionMatrixDisplay(cm, display_labels=labels).plot(ax=ax, cmap="Greens", colorbar=False,
                                                           values_format="d")
    ax.set_title(title, fontsize=11)
    ax.set_xlabel("Predicted label")
    ax.set_ylabel("True label")
    plt.setp(ax.get_xticklabels(), rotation=30, ha="right")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)
    return cm


def fmt(x: float) -> str:
    return f"{x:.3f}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, help="corpus folder (default: data/bbc if present, else data/sample)")
    ap.add_argument("--models", type=Path, default=C.MODELS_DIR)
    ap.add_argument("--out", type=Path, default=C.REPORTS_DIR)
    args = ap.parse_args(argv)

    corpus = C.load_corpus(args.data)
    X_train, X_test, y_train, y_test = C.split(corpus)
    meta = chosen_metadata(corpus, args.models)
    params = meta["params"]
    confidence = meta["confidence"]
    ngram = tuple(params["ngram_range"])

    lr = build_pipeline(params["C"], ngram)
    models = {
        "Majority class": Pipeline([("tfidf", features(ngram)), ("clf", DummyClassifier(strategy="most_frequent"))]),
        "Multinomial Naive Bayes": Pipeline([("tfidf", features(ngram)), ("clf", MultinomialNB())]),
        f"Logistic Regression (chosen; C={params['C']:g}, ngrams={ngram})": lr,
        "Logistic Regression + sigmoid calibration (deployed)": calibrated(build_pipeline(params["C"], ngram)),
        "Linear SVM": Pipeline([("tfidf", features(ngram)), ("clf", LinearSVC(C=1.0, random_state=C.SEED))]),
    }
    rows = []
    deployed_probs = None
    for name, model in models.items():
        model.fit(X_train, y_train)
        rows.append({"model": name, **scores(y_test, model.predict(X_test))})
        if name.endswith("(deployed)"):
            deployed_probs = (model.predict_proba(X_test), model.classes_)
    table = pd.DataFrame(rows)

    labels = sorted(set(corpus.labels))
    lr_pred = lr.predict(X_test)
    report = classification_report(y_test, lr_pred, labels=labels, output_dict=True, zero_division=0)
    terms = top_terms(lr)

    args.out.mkdir(parents=True, exist_ok=True)
    table.to_csv(args.out / "metrics.csv", index=False)
    cm = save_confusion_matrix(y_test, lr_pred, labels, args.out / "confusion_matrix.png",
                               f"Logistic Regression - {corpus.name} test split (n={len(y_test)})")

    sample = corpus.is_sample
    lines: list[str] = ["# AI component evaluation", ""]
    if sample:
        lines += ["> **Sample corpus — not the final evaluation.** These numbers come from the small, "
                  "hand-written corpus in `data/sample/` (used for tests and the demo model). The test "
                  f"split has only {len(y_test)} documents, so the scores are not meaningful as a measure "
                  "of model quality. Download the BBC News dataset (`data/README.md`), then re-run "
                  "`python training/train.py` and `python training/evaluate.py` for the real report.", ""]
    lines += [
        f"- **Dataset:** {C.dataset_description(corpus)}",
        f"- **Documents:** {len(corpus.texts)} ({len(X_train)} train / {len(X_test)} test), labels: {', '.join(labels)}",
        f"- **Split:** stratified {int((1 - C.TEST_SIZE) * 100)}/{int(C.TEST_SIZE * 100)}, random_state={C.SEED}",
        f"- **Chosen model:** TF-IDF (n-grams {ngram}, sublinear tf, English stop words) + Logistic Regression, "
        f"C={params['C']:g} — chosen by 5-fold CV (macro F1) on the training split",
        f"- **Generated:** {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC",
        "",
        "## 1. Model comparison (same test split)",
        "",
        "| Model | Accuracy | Macro precision | Macro recall | Macro F1 |",
        "|-------|---------:|----------------:|-------------:|---------:|",
    ]
    for r in rows:
        lines.append(f"| {r['model']} | {fmt(r['accuracy'])} | {fmt(r['macro_precision'])} | "
                     f"{fmt(r['macro_recall'])} | {fmt(r['macro_f1'])} |")
    lines += ["", "All baselines use the same TF-IDF features as the chosen model; Linear SVM uses C=1.", "",
              "## 2. Per-class results (Logistic Regression)", "",
              "| Class | Precision | Recall | F1 | Support |", "|-------|----------:|-------:|---:|--------:|"]
    for label in labels:
        r = report[label]
        lines.append(f"| {label} | {fmt(r['precision'])} | {fmt(r['recall'])} | {fmt(r['f1-score'])} | {int(r['support'])} |")
    lines += ["", "## 3. Confusion matrix (Logistic Regression)", "",
              "![Confusion matrix](confusion_matrix.png)", "",
              "Rows are true labels, columns predicted labels.", "",
              "| true \\ predicted | " + " | ".join(labels) + " |",
              "|---|" + "---:|" * len(labels)]
    for label, row in zip(labels, cm):
        lines.append(f"| {label} | " + " | ".join(str(int(v)) for v in row) + " |")
    lines += ["", "## 4. Top 10 terms per class (highest Logistic Regression weights)", "",
              "| Class | Terms |", "|-------|-------|"]
    for label in labels:
        lines.append(f"| {label} | {', '.join(terms[label])} |")
    # --- confidence threshold (docs/06 §2) ---------------------------------------
    t = confidence["recommended_threshold"]
    lr_probs = lr.predict_proba(X_test)
    ece_raw_test = expected_calibration_error(lr_probs, y_test, lr.classes_)
    probs, classes = deployed_probs
    ece_cal_test = expected_calibration_error(probs, y_test, classes)
    conf = probs.max(axis=1)
    correct = np.asarray(classes)[probs.argmax(axis=1)] == np.asarray(y_test)
    kept = conf >= t
    lines += ["", "## 5. Confidence and the low-confidence threshold", "",
              "Plain Logistic Regression on TF-IDF is **under-confident**: its top probability is lower "
              "than its real hit rate, so a fixed 0.45 cut-off flagged many correct suggestions as "
              "\"not confident\". The deployed model therefore wraps the same pipeline in sigmoid (Platt) "
              "calibration fitted on 5-fold out-of-fold scores (`CalibratedClassifierCV(ensemble=False)`: "
              "one LR fitted on the whole training split, so labels and the scores in §1 do not change; "
              "only the probabilities do).", "",
              "| Expected calibration error (10 bins) | Uncalibrated LR | Calibrated (deployed) |",
              "|---|---:|---:|",
              f"| Training split, 5-fold out-of-fold | {fmt(confidence['ece_uncalibrated_oof'])} | {fmt(confidence['ece_calibrated_oof'])} |",
              f"| Held-out test split | {fmt(ece_raw_test)} | {fmt(ece_cal_test)} |",
              "",
              f"**Threshold rule (fixed before looking at the test split):** {confidence['rule']}, measured on "
              f"{confidence['selection_data']} of the calibrated model. A suggestion shown as confident "
              "should be wrong at most about 1 time in 100; below the threshold the UI shows the "
              "alternatives instead (\"No confident category suggestion\").", "",
              f"**Chosen threshold: {t:.2f}** (backend `AI_LOW_CONFIDENCE` default; also exposed as "
              "`recommended_threshold` by `GET /health`).", "",
              "Validation (out-of-fold, training split) — calibrated probabilities:", "",
              "| Threshold | Coverage (kept) | Accuracy of kept | Accuracy of flagged | Flagged |",
              "|---:|---:|---:|---:|---:|"]
    for r in confidence["table"]:
        mark = " **←**" if r["threshold"] == t else ""
        acc_k = "—" if r["accuracy_kept"] is None else fmt(r["accuracy_kept"])
        acc_f = "—" if r["accuracy_flagged"] is None else fmt(r["accuracy_flagged"])
        lines.append(f"| {r['threshold']:.2f}{mark} | {fmt(r['coverage'])} | {acc_k} | {acc_f} | {r['n_flagged']} |")
    lines += ["", "For comparison, the same rule on *uncalibrated* out-of-fold probabilities:", "",
              "| Threshold | Coverage (kept) | Accuracy of kept | Flagged |", "|---:|---:|---:|---:|"]
    for r in confidence["uncalibrated_table"]:
        acc_k = "—" if r["accuracy_kept"] is None else fmt(r["accuracy_kept"])
        lines.append(f"| {r['threshold']:.2f} | {fmt(r['coverage'])} | {acc_k} | {r['n_flagged']} |")
    raw_same = next((r for r in confidence["uncalibrated_table"]
                     if r["accuracy_kept"] is not None and r["accuracy_kept"] >= confidence["target_accuracy"]), None)
    if raw_same:
        lines += ["", f"On BBC-like (in-distribution) text the same rule on uncalibrated probabilities would pick "
                      f"{raw_same['threshold']:.2f} (coverage {raw_same['coverage']:.1%}), a similar operating point. "
                      "What calibration adds is that the percentage shown to writers and editors "
                      "(\"AI suggested: Technology, 87%\") now means what it says, and the cut-off sits where "
                      "the numbers say it should rather than at a guessed value."]
    lines += ["",
              f"**Check on the held-out test split** (n={len(y_test)}, not used to choose anything): at "
              f"{t:.2f}, {int(kept.sum())} suggestions kept ({kept.mean():.1%}) with accuracy "
              f"{(correct[kept].mean() if kept.any() else float('nan')):.3f}; {int((~kept).sum())} flagged"
              + (f" (accuracy {correct[~kept].mean():.3f})." if (~kept).any() else "."), "",
              "**Limits.** The BBC data has five topics only. An article about a topic the model never saw "
              "(health, science) is out of distribution: calibration on BBC cannot promise how confident the "
              "model is there, which is exactly when the threshold and the writer's own choice matter.", ""]
    lines += ["", "## 6. Live metrics", "",
              "Category and tag acceptance rates are measured in the running platform (admin page `/admin/ai`), "
              "not by this script.", ""]
    (args.out / "evaluation.md").write_text("\n".join(lines), encoding="utf-8")

    print(table.to_string(index=False, float_format=lambda v: f"{v:.3f}"))
    print(f"Wrote {args.out / 'evaluation.md'}" + ("  (sample corpus - not the final evaluation)" if sample else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
