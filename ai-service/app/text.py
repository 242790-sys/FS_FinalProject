"""Text helpers shared by the classifier, tag extractor and similarity index."""
from __future__ import annotations

import re

from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS

_TOKEN = re.compile(r"(?u)\b\w\w+\b")  # scikit-learn's default token pattern
_BREAK = re.compile(r"[.!?;:,()\"\n\r\t]+|\s[-–—]\s")


def combine(title: str, text: str) -> str:
    """Title is repeated once so its words carry a little more weight than body words."""
    title = (title or "").strip()
    text = (text or "").strip()
    return f"{title}\n{title}\n{text}" if title else text


def tag_terms(text: str) -> list[str]:
    """Uni- and bi-grams for tag extraction.

    Unlike scikit-learn's analyzer, a bigram is only formed from two words that are
    adjacent in the original text, so "future of artificial" never yields "future artificial".
    """
    terms: list[str] = []
    for chunk in _BREAK.split(text.lower()):  # no bigrams across punctuation
        prev: str | None = None
        for tok in _TOKEN.findall(chunk):
            if tok in ENGLISH_STOP_WORDS:
                prev = None
                continue
            terms.append(tok)
            if prev is not None:
                terms.append(f"{prev} {tok}")
            prev = tok
    return terms
