from __future__ import annotations

import pytest

from app.tags import MAX_TAGS, TagExtractor, display, is_valid_term, lemma_key, slugify


@pytest.mark.parametrize("term,ok", [
    ("ai", False),            # under 3 characters
    ("2024", False),          # number
    ("covid19", False),       # contains a digit
    ("march", False),         # month name
    ("sales december", False),  # bigram with a month
    ("10 goals", False),
    ("healthcare", True),
    ("machine learning", True),
])
def test_term_filter(term, ok):
    assert is_valid_term(term) is ok


def test_slug_lemma_display():
    assert slugify("Machine Learning!") == "machine-learning"
    assert lemma_key("Robots") == lemma_key("robot")
    assert lemma_key("batteries") == "battery"
    assert lemma_key("business") == "business"  # 'ss' ending kept
    assert display("artificial intelligence") == "Artificial Intelligence"
    assert display("machine-learning") == "Machine Learning"


TEXT = (
    "Artificial intelligence is changing healthcare. Hospitals use machine learning to read scans, "
    "and artificial intelligence tools help doctors in healthcare plan treatment. In March 2024 a "
    "hospital trial of machine learning software reduced waiting times by 20 percent. Healthcare "
    "staff said artificial intelligence must stay under human control."
)


def test_suggest_filters_and_caps():
    tags = TagExtractor().suggest("The Future of Artificial Intelligence in Healthcare", TEXT)
    assert 0 < len(tags) <= MAX_TAGS
    lowered = [t.lower() for t in tags]
    assert "artificial intelligence" in lowered
    assert "healthcare" in lowered
    for t in tags:
        assert t == display(t)  # title-cased
        assert not any(ch.isdigit() for ch in t)
        assert "march" not in t.lower()
        assert len(t) >= 3
    # unigrams already covered by a chosen bigram are not repeated
    assert "intelligence" not in lowered and "artificial" not in lowered


def test_suggest_prefers_existing_tags():
    ex = TagExtractor()
    ex.set_platform(["A short note on clinic opening hours."], ["doctor", "Hospitals", "unused-tag"])
    tags = ex.suggest("The Future of Artificial Intelligence in Healthcare", TEXT)
    # 'doctors' and 'hospital' match existing slugs by lemma and come first, with the stored display name
    assert set(tags[:2]) == {"Doctor", "Hospitals"}
    assert "Unused Tag" not in tags
    assert len(tags) <= MAX_TAGS


def test_empty_text_gives_no_tags():
    assert TagExtractor().suggest("", "the and of 2024 in") == []


# --- M9 noise filters -------------------------------------------------------------
from app.tags import GENERIC_WORDS  # noqa: E402
from tests.demo_article import DEMO_TEXT, DEMO_TITLE  # noqa: E402


@pytest.mark.parametrize("term", [
    "says", "said", "told", "according", "doctors say", "officials told", "year",
    "people", "new hospital", "future",
])
def test_reporting_verbs_and_generic_words_are_not_tags(term):
    assert is_valid_term(term) is False


def test_generic_list_covers_reporting_verbs():
    assert {"say", "says", "said", "told", "according"} <= GENERIC_WORDS


def test_one_off_bigram_is_dropped_but_title_or_repeated_bigram_kept():
    text = ("Nurses track patient risk on a new dashboard. The dashboard helps wards. "
            "Cloud computing keeps the dashboard running, and cloud computing is cheap.")
    tags = [t.lower() for t in TagExtractor().suggest("Ward dashboards", text)]
    assert "patient risk" not in tags          # once, not in title, not a known tag
    assert "cloud computing" in tags            # appears twice
    tags_t = [t.lower() for t in TagExtractor().suggest("Patient risk scores", text)]
    assert "patient risk" in tags_t             # in the title


def test_no_bigram_overlap_or_fragment():
    tags = [t.lower() for t in TagExtractor().suggest(DEMO_TITLE, DEMO_TEXT)]
    assert "machine learning" in tags
    assert "learning models" not in tags
    words = [w for t in tags for w in t.split()]
    assert len(words) == len(set(words)), tags  # no word appears in two tags


def test_demo_article_tags():
    """docs/09 §4 step 2: expect AI, Machine Learning and Healthcare/Hospitals, no noise."""
    tags = [t.lower() for t in TagExtractor().suggest(DEMO_TITLE, DEMO_TEXT)]
    assert {"artificial intelligence", "machine learning"} <= set(tags)
    assert {"healthcare", "hospital", "hospitals"} & set(tags)
    for bad in ("doctors say", "learning models", "patient risk", "future"):
        assert bad not in tags


def test_singular_and_plural_are_counted_together():
    text = "The hospital opened. Hospitals nearby closed. Another hospital expanded."
    tags = [t.lower() for t in TagExtractor().suggest("", text)]
    assert tags.count("hospital") + tags.count("hospitals") == 1
    assert tags[0] == "hospital"
