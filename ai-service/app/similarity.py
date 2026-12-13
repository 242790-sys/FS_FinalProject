"""In-memory TF-IDF index of published articles for related-article suggestions (docs/06 §4).

Unigram TF-IDF (sublinear tf, English stop words): bigrams dilute cosine scores on short
articles. The index is rebuilt from the stored documents on every update (published articles are
few, so this takes milliseconds) and swapped in under a lock, so readers always see a
complete, consistent index.
"""
from __future__ import annotations

import threading
from dataclasses import dataclass, field

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer

from .text import combine

MIN_SCORE = 0.10


@dataclass(frozen=True)
class IndexedArticle:
    id: int | str
    title: str
    text: str
    tags: tuple[str, ...] = field(default_factory=tuple)

    def document(self) -> str:
        # Tags are added as plain words so shared tags pull articles together.
        return combine(self.title, self.text) + ("\n" + " ".join(self.tags) if self.tags else "")


@dataclass
class _Snapshot:
    ids: list[int | str]
    vectorizer: TfidfVectorizer | None
    matrix: object | None  # sparse, rows L2-normalised


def _key(article_id: int | str) -> str:
    return str(article_id)


class SimilarityIndex:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._docs: dict[str, IndexedArticle] = {}
        self._snap = _Snapshot(ids=[], vectorizer=None, matrix=None)

    def __len__(self) -> int:
        with self._lock:
            return len(self._docs)

    def articles(self) -> list[IndexedArticle]:
        with self._lock:
            return list(self._docs.values())

    def update(self, articles: list[IndexedArticle], full: bool = False) -> int:
        """full=True replaces the index; otherwise upsert by id. Returns the index size."""
        with self._lock:
            docs = {} if full else dict(self._docs)
            for a in articles:
                docs[_key(a.id)] = a
            snap = self._build(list(docs.values()))
            self._docs, self._snap = docs, snap
            return len(docs)

    @staticmethod
    def _build(articles: list[IndexedArticle]) -> _Snapshot:
        if not articles:
            return _Snapshot(ids=[], vectorizer=None, matrix=None)
        vec = TfidfVectorizer(ngram_range=(1, 1), stop_words="english", sublinear_tf=True)
        try:
            matrix = vec.fit_transform([a.document() for a in articles])
        except ValueError:  # every document was empty / only stop words
            return _Snapshot(ids=[a.id for a in articles], vectorizer=None, matrix=None)
        return _Snapshot(ids=[a.id for a in articles], vectorizer=vec, matrix=matrix)

    def related(self, title: str, text: str, k: int = 4,
                exclude_id: int | str | None = None) -> list[tuple[int | str, float]]:
        snap = self._snap  # atomic read of the current snapshot
        if snap.vectorizer is None or snap.matrix is None:
            return []
        query = snap.vectorizer.transform([combine(title, text)])
        scores = np.asarray((snap.matrix @ query.T).toarray()).ravel()  # cosine: rows are L2-normalised
        exclude = None if exclude_id is None else _key(exclude_id)
        order = np.argsort(-scores, kind="stable")
        out: list[tuple[int | str, float]] = []
        for i in order:
            score = float(scores[i])
            if score < MIN_SCORE:
                break
            if exclude is not None and _key(snap.ids[i]) == exclude:
                continue
            out.append((snap.ids[i], round(score, 4)))
            if len(out) >= k:
                break
        return out
