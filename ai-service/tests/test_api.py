from __future__ import annotations

import pytest

from tests.conftest import TOKEN

TECH = {
    "title": "New smartphone chip uses artificial intelligence",
    "text": "The software company unveiled a faster processor for smartphones. Engineers said the "
            "artificial intelligence features run on the device, and a security update protects user data.",
}

ARTICLES = [
    {"id": 1, "title": "Striker scores twice in league win",
     "text": "The striker scored two goals as the football club won the league match at home.",
     "tags": ["football"]},
    {"id": 2, "title": "Club signs young midfielder",
     "text": "The football club signed a midfielder for a record transfer fee before the league season.",
     "tags": ["football", "transfers"]},
    {"id": 3, "title": "Bank profits rise",
     "text": "The bank reported higher quarterly profits as interest income grew and shares rallied.",
     "tags": ["banking"]},
]


# --- health --------------------------------------------------------------------
def test_health_is_public_and_reports_version(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["model_version"].startswith("tfidf-lr-")
    t = body["recommended_threshold"]
    assert t is not None and 0.0 < t < 1.0
    assert isinstance(body["indexed"], int)


def test_health_reports_how_many_articles_are_indexed(client, auth):
    client.post("/reindex", json={"articles": [], "full": True}, headers=auth)
    assert client.get("/health").json()["indexed"] == 0
    client.post("/reindex", json={"articles": [{"id": "a1", "title": "Chips", "text": "New chip design."},
                                               {"id": "a2", "title": "Votes", "text": "Election results."}],
                                  "full": True}, headers=auth)
    assert client.get("/health").json()["indexed"] == 2


# --- auth ----------------------------------------------------------------------
@pytest.mark.parametrize("method,path,payload", [
    ("post", "/classify", TECH),
    ("post", "/related", {**TECH, "k": 4}),
    ("post", "/reindex", {"articles": []}),
])
@pytest.mark.parametrize("headers", [{}, {"X-Internal-Token": "wrong"}, {"X-Internal-Token": ""}])
def test_protected_endpoints_require_token(client, method, path, payload, headers):
    r = getattr(client, method)(path, json=payload, headers=headers)
    assert r.status_code == 401


def test_auth_checked_before_body_validation(client):
    r = client.post("/classify", json={"title": "x" * 301, "text": ""})
    assert r.status_code == 401


def test_unset_token_refuses_everything(client, monkeypatch):
    monkeypatch.delenv("AI_SERVICE_TOKEN")
    r = client.post("/classify", json=TECH, headers={"X-Internal-Token": ""})
    assert r.status_code == 401


# --- classify ------------------------------------------------------------------
def test_classify_shape_and_probabilities(client, auth):
    r = client.post("/classify", json=TECH, headers=auth)
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"model_version", "category", "alternatives", "tags"}
    assert body["category"]["label"] == "tech"
    assert len(body["alternatives"]) == 3
    confs = [body["category"]["confidence"]] + [a["confidence"] for a in body["alternatives"]]
    assert all(0.0 <= c <= 1.0 for c in confs)
    assert confs == sorted(confs, reverse=True)
    assert sum(confs) <= 1.0 + 1e-3
    labels = [body["category"]["label"]] + [a["label"] for a in body["alternatives"]]
    assert len(set(labels)) == 4
    assert isinstance(body["tags"], list) and len(body["tags"]) <= 5
    assert all(isinstance(t, str) and t for t in body["tags"])


def test_model_probabilities_sum_to_one(model_dir):
    from app.model import load_model

    model = load_model(model_dir)
    ranked = model.predict(TECH["title"], TECH["text"])
    assert len(ranked) == 5
    assert sum(p for _, p in ranked) == pytest.approx(1.0, abs=1e-6)


def test_classify_returns_honest_low_confidence(client, auth):
    """Ambiguous text: the service must still answer; the caller applies the 0.45 threshold."""
    r = client.post("/classify", json={"title": "Notes", "text": "Some words about a thing."}, headers=auth)
    assert r.status_code == 200
    assert 0.0 < r.json()["category"]["confidence"] < 1.0


# --- input limits ----------------------------------------------------------------
@pytest.mark.parametrize("payload", [
    {"title": "x" * 301, "text": "body"},
    {"title": "ok", "text": "x" * 100_001},
    {"title": "   ", "text": ""},
    {"text": "missing title is fine but this one has no title and no text", "title": None},
])
def test_classify_input_limits(client, auth, payload):
    r = client.post("/classify", json=payload, headers=auth)
    assert r.status_code == 422


def test_classify_accepts_maximum_sizes(client, auth):
    r = client.post("/classify", json={"title": "t" * 300, "text": "word " * 20_000}, headers=auth)
    assert r.status_code == 200


def test_related_and_reindex_limits(client, auth):
    assert client.post("/related", json={"title": "x" * 301, "text": "a"}, headers=auth).status_code == 422
    assert client.post("/related", json={**TECH, "k": 0}, headers=auth).status_code == 422
    bad = {"articles": [{"id": 1, "title": "t", "text": "x" * 100_001, "tags": []}]}
    assert client.post("/reindex", json=bad, headers=auth).status_code == 422


# --- related + reindex -------------------------------------------------------------
def test_related_empty_index(client, auth):
    r = client.post("/related", json={**TECH, "k": 4}, headers=auth)
    assert r.status_code == 200
    assert r.json() == {"items": []}


def test_related_excludes_self_and_low_scores(client, auth):
    assert client.post("/reindex", json={"articles": ARTICLES, "full": True}, headers=auth).json() == {"indexed": 3}
    query = {"article_id": 1, "title": ARTICLES[0]["title"], "text": ARTICLES[0]["text"], "k": 4}
    items = client.post("/related", json=query, headers=auth).json()["items"]
    ids = [i["article_id"] for i in items]
    assert 1 not in ids
    assert ids and ids[0] == 2  # the other football article
    assert 3 not in ids  # banking article shares no terms -> below 0.10
    assert all(i["score"] >= 0.10 for i in items)
    assert [i["score"] for i in items] == sorted((i["score"] for i in items), reverse=True)


def test_related_respects_k(client, auth):
    many = [{"id": n, "title": "Football league match", "text": f"football league goal match {n}", "tags": []}
            for n in range(10)]
    client.post("/reindex", json={"articles": many, "full": True}, headers=auth)
    items = client.post("/related", json={"title": "Football league", "text": "goal match", "k": 2},
                        headers=auth).json()["items"]
    assert len(items) == 2


def test_reindex_upsert_vs_full(client, auth):
    client.post("/reindex", json={"articles": ARTICLES, "full": True}, headers=auth)
    index = client.app.state.index
    assert len(index) == 3

    # upsert: replaces id 3, adds id 4, keeps 1 and 2
    upd = [{"id": 3, "title": "Bank merger", "text": "Two banks agree a merger.", "tags": []},
           {"id": 4, "title": "Tennis final", "text": "The champion reached the final.", "tags": []}]
    assert client.post("/reindex", json={"articles": upd}, headers=auth).json() == {"indexed": 2}
    assert len(index) == 4
    assert {a.title for a in index.articles()} >= {"Bank merger", "Striker scores twice in league win"}
    assert "Bank profits rise" not in {a.title for a in index.articles()}

    # full: replaces everything
    assert client.post("/reindex", json={"articles": upd[:1], "full": True}, headers=auth).json() == {"indexed": 1}
    assert [a.id for a in index.articles()] == [3]


def test_string_ids_round_trip(client, auth):
    arts = [{"id": "a-1", "title": "Football league", "text": "football league goal", "tags": []},
            {"id": "a-2", "title": "Football cup", "text": "football cup goal", "tags": []}]
    client.post("/reindex", json={"articles": arts, "full": True}, headers=auth)
    items = client.post("/related", json={"article_id": "a-1", "title": "Football league",
                                          "text": "football league goal"}, headers=auth).json()["items"]
    assert [i["article_id"] for i in items] == ["a-2"]


def test_reindexed_tags_are_preferred(client, auth):
    arts = [{"id": 9, "title": "Phones", "text": "A phone review.", "tags": ["Smartphones", "processor"]}]
    client.post("/reindex", json={"articles": arts, "full": True}, headers=auth)
    tags = client.post("/classify", json=TECH, headers=auth).json()["tags"]
    assert tags[:2] == ["Smartphones", "Processor"] or tags[:2] == ["Processor", "Smartphones"]


def test_missing_model_gives_clear_error(tmp_path, monkeypatch):
    from app.model import ModelNotFoundError, load_model

    with pytest.raises(ModelNotFoundError, match="training/train.py"):
        load_model(tmp_path)


def test_docs_are_disabled_in_production(monkeypatch):
    from app import main

    monkeypatch.setenv("AI_ENV", "production")
    assert main.docs_enabled() is False
    monkeypatch.setenv("AI_ENV", "development")
    assert main.docs_enabled() is True
