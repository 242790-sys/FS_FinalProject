"""Check that the Groq account and key work. Sends one short made-up text.

    .venv\\Scripts\\python check_groq.py

Reads GROQ_API_KEY from the environment or ai-service/.env. Never prints the key.
"""

import json
import sys
import time
import urllib.error
import urllib.request

from app.main import os  # importing the app also loads ai-service/.env

BASE = "https://api.groq.com/openai/v1"
MODEL = "openai/gpt-oss-120b"
TEXT = (
    "The town library reopened on Monday after a year of repairs. It has a new reading "
    "room, longer evening hours and a free homework club for children."
)
HINTS = {
    401: "The key is wrong or was deleted. Create a new one.",
    403: "Groq refused this account or location. Check the Groq console for a message.",
    404: "This model is not available to the account.",
    429: "The free limit is used up for now. Wait and try again.",
}


def call(path: str, key: str, body: dict | None = None):
    request = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode() if body else None,
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "User-Agent": "sonder-ai-service",  # the default Python agent is blocked
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response), response.headers


def main() -> int:
    key = os.environ.get("GROQ_API_KEY", "").strip()
    if not key:
        print("GROQ_API_KEY is not set in ai-service/.env.")
        return 1
    try:
        models, _ = call("/models", key)
        available = MODEL in {m["id"] for m in models["data"]}
        print(f"Key accepted. {MODEL} available: {'yes' if available else 'NO'}")
        if not available:
            return 1
        started = time.perf_counter()
        reply, headers = call(
            "/chat/completions",
            key,
            {
                "model": MODEL,
                "messages": [{"role": "user", "content": f"Summarise in one sentence:\n{TEXT}"}],
                "max_completion_tokens": 400,
                "reasoning_effort": "low",
            },
        )
    except urllib.error.HTTPError as error:
        print(f"Groq answered {error.code}. {HINTS.get(error.code, 'Try again later.')}")
        return 1
    except (urllib.error.URLError, TimeoutError):
        print("Couldn't reach Groq. Check the internet connection.")
        return 1
    print(f"Answered in {time.perf_counter() - started:.1f}s: {reply['choices'][0]['message']['content']}")
    print(f"Tokens used: {reply['usage']['total_tokens']}")
    for name, label in (
        ("x-ratelimit-limit-requests", "Requests allowed per day"),
        ("x-ratelimit-limit-tokens", "Tokens allowed per minute"),
    ):
        print(f"{label}: {headers.get(name, 'not stated')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
