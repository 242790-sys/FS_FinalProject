"""Shared dataset helpers for train.py and evaluate.py.

A corpus is a folder with one sub-folder per label, each holding UTF-8 (or Latin-1) .txt
files, one article per file. This is the layout of the BBC News dataset and of the
original sample corpus in data/sample/.
"""
from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
BBC_DIR = DATA_DIR / "bbc"
SAMPLE_DIR = DATA_DIR / "sample"
MODELS_DIR = ROOT / "models"
REPORTS_DIR = ROOT / "reports"

# Make `app` importable when scripts are run as `python training/train.py`.
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

SEED = 42
TEST_SIZE = 0.20
EXPECTED_LABELS = ("business", "entertainment", "politics", "sport", "tech")


@dataclass
class Corpus:
    name: str          # "bbc" or "sample"
    path: Path
    texts: list[str]
    labels: list[str]

    @property
    def is_sample(self) -> bool:
        return self.name == "sample"


def _read(path: Path) -> str:
    raw = path.read_bytes()
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:  # some BBC files are Latin-1
        return raw.decode("latin-1")


def _has_docs(folder: Path) -> bool:
    return folder.is_dir() and any(folder.glob("*/*.txt"))


def load_folder(folder: Path, name: str) -> Corpus:
    texts: list[str] = []
    labels: list[str] = []
    for label_dir in sorted(p for p in folder.iterdir() if p.is_dir()):
        for f in sorted(label_dir.glob("*.txt")):
            text = _read(f).strip()
            if text:
                texts.append(text)
                labels.append(label_dir.name)
    if not texts:
        raise SystemExit(f"No .txt documents found under {folder}")
    return Corpus(name=name, path=folder, texts=texts, labels=labels)


def load_corpus(data_dir: Path | None = None) -> Corpus:
    """Use data/bbc/ when present, else the bundled sample corpus (or an explicit folder)."""
    if data_dir is not None:
        name = "bbc" if data_dir.resolve() == BBC_DIR.resolve() else data_dir.name
        return load_folder(data_dir, name)
    if _has_docs(BBC_DIR):
        return load_folder(BBC_DIR, "bbc")
    return load_folder(SAMPLE_DIR, "sample")


def split(corpus: Corpus):
    """Stratified 80/20 split with a fixed seed. Same split in train.py and evaluate.py."""
    return train_test_split(
        corpus.texts,
        corpus.labels,
        test_size=TEST_SIZE,
        stratify=corpus.labels,
        random_state=SEED,
    )


def dataset_description(corpus: Corpus) -> str:
    if corpus.name == "bbc":
        return "BBC News dataset (data/bbc/)"
    if corpus.name == "sample":
        return "Sonder sample corpus (data/sample/) - sample corpus, not the final evaluation"
    return f"custom corpus ({corpus.path})"
