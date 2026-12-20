"""/summarise and the Groq client, against a local fake server. Nothing here uses the internet."""
from __future__ import annotations

import json
import logging
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app import summary

KEY = "gsk_test-not-a-real-key"
STORY = {"title": "Quiet towns", "text": "The secret harbour plan was approved on Monday."}
GOOD = {"summary": "The harbour plan passed.", "key_points": ["It passed on Monday."]}


def reply(content) -> dict:
    text = content if isinstance(content, str) else json.dumps(content)
    return {"choices": [{"message": {"content": text}}], "usage": {"total_tokens": 321}}


class FakeGroq:
    def __init__(self):
        self.answers: list[tuple[int, dict, dict]] = []  # status, body, headers
        self.requests: list[tuple[dict, dict]] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                fake.requests.append((dict(self.headers), body))
                status, payload, headers = fake.answers.pop(0)
                data = json.dumps(payload).encode()
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}/v1"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


@pytest.fixture()
def waits(monkeypatch):
    seen: list[float] = []
    monkeypatch.setattr(summary.time, "sleep", seen.append)
    return seen


@pytest.fixture()
def groq(monkeypatch, waits):
    fake = FakeGroq()
    monkeypatch.setenv("GROQ_API_KEY", KEY)
    monkeypatch.setattr(summary.GroqProvider, "url", fake.url)
    yield fake
    fake.server.shutdown()
    fake.server.server_close()


def test_returns_the_summary_and_asks_for_strict_json(client, auth, groq):
    groq.answers = [(200, reply(GOOD), {})]
    res = client.post("/summarise", json=STORY, headers=auth)
    assert res.status_code == 200
    assert res.json() == {**GOOD, "model": "openai/gpt-oss-120b", "truncated": False}
    headers, body = groq.requests[0]
    assert headers["Authorization"] == f"Bearer {KEY}"
    assert body["response_format"]["json_schema"]["strict"] is True
    assert STORY["text"] in body["messages"][1]["content"]
    assert STORY["text"] not in body["messages"][0]["content"]


def test_needs_the_internal_token(client, groq):
    assert client.post("/summarise", json=STORY).status_code == 401
    assert groq.requests == []


def test_without_a_key_only_summaries_are_off(client, auth):
    res = client.post("/summarise", json=STORY, headers=auth)
    assert (res.status_code, res.json()["detail"]) == (503, "not_configured")
    assert client.post("/classify", json=STORY, headers=auth).status_code == 200


def test_unknown_provider_is_not_configured(client, auth, monkeypatch):
    monkeypatch.setenv("SUMMARY_PROVIDER", "nobody")
    assert client.post("/summarise", json=STORY, headers=auth).json()["detail"] == "not_configured"


def test_another_provider_can_be_plugged_in(client, auth, monkeypatch):
    class Other:
        name, model = "other", "other-1"

        def complete(self, instructions, article, schema):
            return summary.Completion(json.dumps(GOOD), 1)

    monkeypatch.setitem(summary.PROVIDERS, "other", Other)
    monkeypatch.setenv("SUMMARY_PROVIDER", "other")
    assert client.post("/summarise", json=STORY, headers=auth).json()["model"] == "other-1"


def test_retries_once_after_a_server_error(client, auth, groq, waits):
    groq.answers = [(500, {}, {}), (200, reply(GOOD), {})]
    assert client.post("/summarise", json=STORY, headers=auth).status_code == 200
    assert waits == [1.0]


def test_waits_as_long_as_a_short_retry_after_asks(client, auth, groq, waits):
    groq.answers = [(429, {}, {"Retry-After": "3"}), (200, reply(GOOD), {})]
    assert client.post("/summarise", json=STORY, headers=auth).status_code == 200
    assert waits == [3.0]


def test_used_up_quota_is_429_without_another_request(client, auth, groq, waits):
    groq.answers = [(429, {}, {"Retry-After": "600"})]
    res = client.post("/summarise", json=STORY, headers=auth)
    assert (res.status_code, res.json()["detail"]) == (429, "quota")
    assert len(groq.requests) == 1 and waits == []


def test_gives_up_after_two_attempts(client, auth, groq):
    groq.answers = [(503, {}, {}), (503, {}, {})]
    assert client.post("/summarise", json=STORY, headers=auth).status_code == 503
    assert len(groq.requests) == 2


@pytest.mark.parametrize(("status", "expected"), [(400, 502), (401, 503), (403, 503), (413, 502)])
def test_does_not_retry_what_cannot_succeed(client, auth, groq, status, expected):
    groq.answers = [(status, {}, {})]
    assert client.post("/summarise", json=STORY, headers=auth).status_code == expected
    assert len(groq.requests) == 1


def test_does_not_follow_redirects_with_the_key(client, auth, groq):
    groq.answers = [(302, {}, {"Location": groq.url})]
    assert client.post("/summarise", json=STORY, headers=auth).status_code == 502
    assert len(groq.requests) == 1


def test_unreachable_provider_is_503(client, auth, groq, monkeypatch):
    monkeypatch.setattr(summary.GroqProvider, "url", "http://127.0.0.1:9/v1")
    assert client.post("/summarise", json=STORY, headers=auth).status_code == 503


@pytest.mark.parametrize("content", ["not json", {"summary": "x"}, {"summary": " ", "key_points": ["a"]}, None])
def test_unusable_answers_are_502(client, auth, groq, content):
    groq.answers = [(200, reply(content) if content else {"choices": []}, {})]
    assert client.post("/summarise", json=STORY, headers=auth).status_code == 502


@pytest.mark.parametrize("letter", ["a", "ب"])
def test_long_stories_are_cut_and_say_so(client, auth, groq, letter):
    groq.answers = [(200, reply(GOOD), {})]
    res = client.post("/summarise", json={"title": "T", "text": letter * 50_000}, headers=auth)
    assert res.json()["truncated"] is True
    sent = groq.requests[0][1]["messages"][1]["content"]
    assert len(sent.encode()) <= summary.MAX_INPUT_BYTES


def test_logs_and_errors_hold_no_key_or_story(client, auth, groq, caplog):
    caplog.set_level(logging.DEBUG)
    groq.answers = [
        (200, reply(GOOD), {}),
        (400, {"error": {"failed_generation": STORY["text"]}}, {}),
        (200, reply(f"oops {STORY['text']}"), {}),
    ]
    answers = [client.post("/summarise", json=STORY, headers=auth).text for _ in range(3)]
    for text in (caplog.text, *answers[1:]):
        assert KEY not in text
        assert "harbour" not in text
