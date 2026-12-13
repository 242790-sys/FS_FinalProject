"""Tag suggestion (docs/06 §3).

1. TF-IDF statistics come from the training corpus (document frequencies saved by
   train.py) plus the published platform articles sent through /reindex.
2. For a new article, score its uni- and bi-grams by sublinear TF x IDF and keep the
   top 15 valid terms.
   Terms that also appear in the title get a small boost (the title says what the
   article is about).
3. Terms matching an existing tag slug (exact or simple lemma match) come first, then
   new terms fill the remaining places.
4. Numbers, month names and terms under 3 characters are dropped; at most 5 tags are
   returned, title-cased for display (the API slugifies them for storage).
5. Noise filters (M9): reporting verbs and generic news words ("says", "told",
   "according", "year", "people"...) are never tags and never part of a bigram tag;
   a bigram must appear at least twice, be in the title, or match an existing tag; and
   two tags never share a word ("machine learning" excludes "learning models",
   and "Healthcare" is not repeated as "Healthcare Staff").
"""
from __future__ import annotations

import math
import re
import threading
from collections import Counter
from collections.abc import Iterable

from .text import tag_terms

TOP_TERMS = 15
TITLE_BOOST = 1.5
BIGRAM_BOOST = 1.3
MAX_TAGS = 5
MIN_TERM_LEN = 3

MONTHS = {
    "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december",
    "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
}
# Reporting verbs and generic news words: frequent in articles but never useful as tags.
GENERIC_WORDS = {
    # reporting / speech verbs
    "say", "says", "said", "saying", "tell", "tells", "told", "telling", "according",
    "added", "adds", "claim", "claims", "claimed", "explain", "explains", "explained",
    "note", "notes", "noted", "state", "states", "stated", "announce", "announces",
    "announced", "warn", "warns", "warned", "report", "reports", "reported", "reporting",
    "believe", "believes", "believed", "think", "thinks", "thought", "expect", "expects",
    "expected", "suggest", "suggests", "suggested", "argue", "argues", "argued", "ask",
    "asked", "asks", "insist", "insists", "insisted", "admit", "admits", "admitted",
    "describe", "describes", "described", "comment", "comments", "commented",
    "spokesman", "spokeswoman", "spokesperson", "interview", "statement",
    # generic nouns / adjectives / verbs
    "year", "years", "month", "months", "week", "weeks", "day", "days", "today",
    "yesterday", "tomorrow", "time", "times", "people", "way", "ways", "thing", "things",
    "number", "numbers", "lot", "lots", "percent", "cent", "part", "parts", "group",
    "future", "new", "old", "big", "small", "good", "bad", "best", "better", "great",
    "high", "low", "long", "short", "real", "major", "main", "key", "important", "able",
    "make", "makes", "made", "making", "use", "uses", "used", "using", "help", "helps",
    "helped", "helping", "work", "works", "worked", "working", "like", "just", "set",
    "come", "comes", "came", "coming", "going", "goes", "went", "want", "wants", "wanted",
    "need", "needs", "needed", "look", "looks", "looking", "know", "known", "really",
    "including", "include", "includes", "according", "told", "start", "starting",
    "started", "end", "ended", "far", "near", "rather", "even", "already", "mr", "mrs",
    "ms", "dr", "bbc", "news", "story", "stories", "article",
}
_DIGIT = re.compile(r"\d")
_NON_SLUG = re.compile(r"[^a-z0-9]+")


def slugify(value: str) -> str:
    return _NON_SLUG.sub("-", value.lower()).strip("-")


def lemma(word: str) -> str:
    """Very small English plural stemmer, enough to match 'robots' with tag 'robot'."""
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and word.endswith(("sses", "xes", "ches", "shes")):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def lemma_key(term_or_slug: str) -> str:
    return "-".join(lemma(t) for t in slugify(term_or_slug).split("-") if t)


def display(term: str) -> str:
    return " ".join(w.capitalize() for w in re.split(r"[\s\-]+", term.strip()) if w)


def is_valid_term(term: str) -> bool:
    if len(term) < MIN_TERM_LEN:
        return False
    for token in term.split():
        if _DIGIT.search(token) or token in MONTHS or token in GENERIC_WORDS:
            return False
        if len(token) < MIN_TERM_LEN:
            return False
    return True


class TagExtractor:
    def __init__(self, background_n: int = 0, background_df: dict[str, int] | None = None):
        self._analyze = tag_terms
        self._bg_n = background_n
        self._bg_df = background_df or {}
        self._lock = threading.Lock()
        self._plat_n = 0
        self._plat_df: Counter[str] = Counter()
        self._known: dict[str, str] = {}  # lemma key -> display name

    # --- corpus updates (called after /reindex) ---------------------------------
    def set_platform(self, texts: Iterable[str], tags: Iterable[str]) -> None:
        df: Counter[str] = Counter()
        n = 0
        for t in texts:
            df.update(set(self._analyze(t)))
            n += 1
        known = {}
        for tag in tags:
            key = lemma_key(tag)
            if key and key not in known:
                known[key] = display(slugify(tag))
        with self._lock:
            self._plat_n, self._plat_df, self._known = n, df, known

    # --- extraction ------------------------------------------------------------
    def _idf(self, term: str, n: int, plat_df: Counter[str]) -> float:
        df = self._bg_df.get(term, 0) + plat_df.get(term, 0)
        return math.log((1 + n) / (1 + df)) + 1.0

    def top_terms(self, title: str, text: str, known: dict[str, str] | None = None) -> list[str]:
        with self._lock:
            n = self._bg_n + self._plat_n
            plat_df = self._plat_df
            known = self._known if known is None else known
        raw = Counter(self._analyze(f"{title}\n{text}"))
        title_terms = set(self._analyze(title or ""))
        # "hospital" and "hospitals" count together, under the form used most often.
        by_key: dict[str, list[tuple[int, str]]] = {}
        for term, tf in raw.items():
            by_key.setdefault(lemma_key(term), []).append((tf, term))
        counts: Counter[str] = Counter()
        for forms in by_key.values():
            forms.sort(key=lambda f: (-f[0], f[1]))
            counts[forms[0][1]] = sum(tf for tf, _ in forms)
            if any(t in title_terms for _, t in forms):
                title_terms.add(forms[0][1])
        # A bigram seen once ("doctors say", "patient risk") is usually an accident of
        # phrasing, unless the title uses it or it is already a tag.
        def keep(term: str, tf: int) -> bool:
            if not is_valid_term(term):
                return False
            return " " not in term or tf >= 2 or term in title_terms or lemma_key(term) in known

        kept = {t: tf for t, tf in counts.items() if keep(t, tf)}
        # Subsumption: a word counts on its own only where it is not part of a kept bigram,
        # so "machine" and "learning" don't outrank "machine learning".
        for term, tf in list(kept.items()):
            if " " in term:
                for w in term.split():
                    if w in kept and " " not in w:
                        kept[w] -= tf
        scored = []
        for term, tf in kept.items():
            if tf <= 0:
                continue
            score = (1.0 + math.log(tf)) * self._idf(term, n, plat_df)
            if term in title_terms:
                score *= TITLE_BOOST
            if " " in term:
                score *= BIGRAM_BOOST  # a repeated two-word phrase is more specific than a word
            scored.append((score, term))
        scored.sort(key=lambda x: (-x[0], x[1]))
        return [t for _, t in scored[:TOP_TERMS]]

    def suggest(self, title: str, text: str) -> list[str]:
        with self._lock:
            known = dict(self._known)
        terms = self.top_terms(title, text, known)
        title_terms = set(self._analyze(title or ""))
        preferred = [t for t in terms if lemma_key(t) in known]
        rest = [t for t in terms if lemma_key(t) not in known]

        chosen: list[str] = []  # raw terms
        for term in preferred + rest:
            words = term.split()
            keys = {lemma_key(c) for c in chosen}
            if lemma_key(term) in keys:
                continue
            word_keys = {lemma(w) for w in words}
            bigram_words = {lemma(w) for c in chosen if " " in c for w in c.split()}
            if len(words) == 1 and word_keys & bigram_words:
                continue  # already covered by a chosen bigram
            if len(words) == 2:
                if word_keys & bigram_words:
                    continue  # shares a word with a chosen bigram: "learning models" after "machine learning"
                inside = [c for c in chosen if " " not in c and lemma(c) in word_keys]
                if any(lemma_key(c) in known for c in inside):
                    continue  # keep the existing tag rather than a new bigram around it
                if inside and term not in title_terms and any(c in title_terms for c in inside):
                    continue  # the title's own word beats a body-only phrase around it
                # a bigram is more descriptive than the unigrams it contains
                chosen = [c for c in chosen if c not in inside]
            if len(chosen) < MAX_TAGS:
                chosen.append(term)
        return [known.get(lemma_key(t), display(t)) for t in chosen[:MAX_TAGS]]
