from __future__ import annotations

import json
import threading

from app.similarity import MIN_SCORE, IndexedArticle, SimilarityIndex


def test_index_excludes_self_and_threshold():
    idx = SimilarityIndex()
    idx.update([
        IndexedArticle(1, "Electric car batteries", "battery technology for electric cars"),
        IndexedArticle(2, "Battery breakthrough", "new battery cells for electric cars charge fast"),
        IndexedArticle(3, "Opera review", "the soprano sang beautifully at the opera house"),
    ], full=True)
    hits = idx.related("Electric car batteries", "battery technology for electric cars", k=4, exclude_id=1)
    assert [h[0] for h in hits] == [2]
    assert all(s >= MIN_SCORE for _, s in hits)
    # without exclusion the article itself is the best match
    assert idx.related("Electric car batteries", "battery technology for electric cars", k=1)[0][0] == 1


def test_concurrent_updates_and_reads_are_safe():
    idx = SimilarityIndex()
    errors: list[Exception] = []

    def writer(start: int):
        try:
            for n in range(start, start + 20):
                idx.update([IndexedArticle(n, f"Football {n}", "football league goal match")])
        except Exception as e:  # pragma: no cover
            errors.append(e)

    def reader():
        try:
            for _ in range(40):
                idx.related("Football", "league goal", k=4)
        except Exception as e:  # pragma: no cover
            errors.append(e)

    threads = [threading.Thread(target=writer, args=(s,)) for s in (0, 100)] + \
              [threading.Thread(target=reader) for _ in range(3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors
    assert len(idx) == 40


def test_metadata_records_dataset(model_dir):
    meta = json.loads((model_dir / "metadata.json").read_text(encoding="utf-8"))
    assert meta["model_version"].startswith("tfidf-lr-")
    assert meta["dataset"]["name"] == "sample"
    assert meta["dataset"]["is_sample"] is True
    assert meta["labels"] == ["business", "entertainment", "politics", "sport", "tech"]
    assert {"C", "ngram_range"} <= set(meta["params"])


def test_split_is_stratified_and_reproducible():
    import corpus

    c = corpus.load_folder(corpus.SAMPLE_DIR, "sample")
    a = corpus.split(c)
    b = corpus.split(c)
    assert a[1] == b[1]
    assert len(a[1]) == round(len(c.texts) * 0.2)
    assert sorted(set(a[3])) == sorted(set(c.labels))  # every label in the test split


def test_sample_corpus_size():
    import corpus

    c = corpus.load_folder(corpus.SAMPLE_DIR, "sample")
    for label in corpus.EXPECTED_LABELS:
        assert c.labels.count(label) >= 15


def test_metadata_records_calibrated_threshold(model_dir):
    from train import THRESHOLD_GRID, FALLBACK_THRESHOLD

    conf = json.loads((model_dir / "metadata.json").read_text(encoding="utf-8"))["confidence"]
    assert conf["recommended_threshold"] in THRESHOLD_GRID + [FALLBACK_THRESHOLD]
    assert [r["threshold"] for r in conf["table"]] == THRESHOLD_GRID
    assert 0.0 <= conf["ece_calibrated_oof"] <= 1.0


def test_choose_threshold_is_smallest_value_meeting_the_target():
    from train import choose_threshold

    table = [
        {"threshold": 0.3, "accuracy_kept": 0.95},
        {"threshold": 0.35, "accuracy_kept": 0.991},
        {"threshold": 0.4, "accuracy_kept": 0.995},
    ]
    assert choose_threshold(table, 0.99) == 0.35
    assert choose_threshold(table, 0.999) == 0.45  # nothing qualifies -> documented fallback
    assert choose_threshold([{"threshold": 0.3, "accuracy_kept": None}], 0.99) == 0.45


def test_threshold_table_and_ece():
    import numpy as np
    from train import expected_calibration_error, threshold_table

    probs = np.array([[0.9, 0.1], [0.6, 0.4], [0.2, 0.8], [0.45, 0.55]])
    y = ["a", "b", "b", "a"]  # 2nd and 4th predictions are wrong
    rows = {r["threshold"]: r for r in threshold_table(probs, y, ["a", "b"])}
    assert rows[0.3]["coverage"] == 1.0 and rows[0.3]["accuracy_kept"] == 0.5
    assert rows[0.7]["coverage"] == 0.5 and rows[0.7]["accuracy_kept"] == 1.0
    assert rows[0.7]["n_flagged"] == 2
    perfect = np.array([[1.0, 0.0], [0.0, 1.0]])
    assert expected_calibration_error(perfect, ["a", "b"], ["a", "b"]) == 0.0


def test_saved_model_is_calibrated_and_probabilities_sum_to_one(model_dir):
    from app.model import load_model

    m = load_model(model_dir)
    ranked = m.predict("Election", "The prime minister called a general election.")
    assert abs(sum(p for _, p in ranked) - 1.0) < 1e-6
    assert m.recommended_threshold is not None
    assert type(m.pipeline).__name__ == "CalibratedClassifierCV"
