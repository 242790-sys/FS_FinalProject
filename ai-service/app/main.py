"""Sonder AI service (docs/06, contract in docs/04 §13).

Suggestions only: this service has no database access and never decides anything.
Every endpoint except /health requires the `X-Internal-Token` header.

Environment:
  AI_SERVICE_TOKEN  shared secret with the API (required; without it every protected call is refused)
  MODEL_DIR         folder with classifier.joblib + metadata.json (default: ai-service/models;
                    a relative path is read from the ai-service folder, e.g. models-sample)
  GROQ_API_KEY      optional; only /summarise needs it (app/summary.py)
All may also be put in ai-service/.env (see .env.example).
"""
from __future__ import annotations

import hmac
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from pydantic import BaseModel, Field, model_validator

from .model import load_model, load_tag_df
from .similarity import IndexedArticle, SimilarityIndex
from .summary import Summary, SummaryError, get_provider, summarise
from .tags import TagExtractor

log = logging.getLogger("sonder.ai")


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader (KEY=VALUE lines). Real environment variables always win."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(Path(__file__).resolve().parents[1] / ".env")

SERVICE_DIR = Path(__file__).resolve().parents[1]
DEFAULT_MODEL_DIR = SERVICE_DIR / "models"


def model_dir_from_env() -> Path:
    """MODEL_DIR, or ai-service/models. Relative paths are read from the ai-service folder,
    so the same value works wherever the process starts (e.g. on a serverless host)."""
    raw = os.environ.get("MODEL_DIR", "").strip()
    if not raw:
        return DEFAULT_MODEL_DIR
    path = Path(raw)
    return path if path.is_absolute() else SERVICE_DIR / path


MAX_TITLE = 300
MAX_TEXT = 100_000
MAX_TAGS_PER_ARTICLE = 50
MAX_REINDEX_ARTICLES = 20_000

ArticleId = int | str


# --- schemas -------------------------------------------------------------------
class _HasContent(BaseModel):
    title: str = Field("", max_length=MAX_TITLE)
    text: str = Field("", max_length=MAX_TEXT)

    @model_validator(mode="after")
    def _not_empty(self):
        if not (self.title.strip() or self.text.strip()):
            raise ValueError("title or text must contain some words")
        return self


class ClassifyRequest(_HasContent):
    pass


class SummariseRequest(BaseModel):
    title: str = Field("", max_length=MAX_TITLE)
    text: str = Field(min_length=1, max_length=MAX_TEXT)


class LabelScore(BaseModel):
    label: str
    confidence: float


class ClassifyResponse(BaseModel):
    model_version: str
    category: LabelScore
    alternatives: list[LabelScore]
    tags: list[str]


class RelatedRequest(_HasContent):
    article_id: ArticleId | None = None
    k: int = Field(4, ge=1, le=20)


class RelatedItem(BaseModel):
    article_id: ArticleId
    score: float


class RelatedResponse(BaseModel):
    items: list[RelatedItem]


class ReindexArticle(BaseModel):
    id: ArticleId
    title: str = Field("", max_length=MAX_TITLE)
    text: str = Field("", max_length=MAX_TEXT)
    tags: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list,
                                                               max_length=MAX_TAGS_PER_ARTICLE)


class ReindexRequest(BaseModel):
    articles: list[ReindexArticle] = Field(max_length=MAX_REINDEX_ARTICLES)
    full: bool = False


class ReindexResponse(BaseModel):
    indexed: int


class HealthResponse(BaseModel):
    status: str
    model_version: str
    # Low-confidence threshold chosen on validation data (metadata.json); informational.
    recommended_threshold: float | None = None
    # Published articles in the related-articles index. 0 after a restart: the API then rebuilds it.
    indexed: int = 0


# --- app state -------------------------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    model_dir = model_dir_from_env()
    app.state.model = load_model(model_dir)  # raises ModelNotFoundError with "run training/train.py"
    n, df = load_tag_df(model_dir)
    app.state.tags = TagExtractor(n, df)
    app.state.index = SimilarityIndex()
    if not os.environ.get("AI_SERVICE_TOKEN"):
        log.warning("AI_SERVICE_TOKEN is not set: every protected endpoint will answer 401.")
    log.info("Loaded model %s", app.state.model.version)
    yield


def require_token(x_internal_token: Annotated[str | None, Header()] = None) -> None:
    expected = os.environ.get("AI_SERVICE_TOKEN", "")
    given = x_internal_token or ""
    if not expected or not hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing or invalid internal token")


def docs_enabled() -> bool:
    """Interactive docs (/docs, /redoc, /openapi.json) are off when AI_ENV=production."""
    return os.environ.get("AI_ENV", "development").strip().lower() != "production"


_DOCS = docs_enabled()
app = FastAPI(
    title="Sonder AI service",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs" if _DOCS else None,
    redoc_url="/redoc" if _DOCS else None,
    openapi_url="/openapi.json" if _DOCS else None,
)
protected = [Depends(require_token)]


@app.get("/health", response_model=HealthResponse)
def health(request: Request) -> HealthResponse:
    model = request.app.state.model
    return HealthResponse(status="ok", model_version=model.version,
                          recommended_threshold=model.recommended_threshold,
                          indexed=len(request.app.state.index))


@app.post("/classify", response_model=ClassifyResponse, dependencies=protected)
def classify(body: ClassifyRequest, request: Request) -> ClassifyResponse:
    model = request.app.state.model
    ranked = model.predict(body.title, body.text)
    top_label, top_p = ranked[0]
    return ClassifyResponse(
        model_version=model.version,
        category=LabelScore(label=top_label, confidence=round(top_p, 4)),
        alternatives=[LabelScore(label=l, confidence=round(p, 4)) for l, p in ranked[1:4]],
        tags=request.app.state.tags.suggest(body.title, body.text),
    )


@app.post("/related", response_model=RelatedResponse, dependencies=protected)
def related(body: RelatedRequest, request: Request) -> RelatedResponse:
    hits = request.app.state.index.related(body.title, body.text, k=body.k, exclude_id=body.article_id)
    return RelatedResponse(items=[RelatedItem(article_id=i, score=s) for i, s in hits])


@app.post("/reindex", response_model=ReindexResponse, dependencies=protected)
def reindex(body: ReindexRequest, request: Request) -> ReindexResponse:
    index: SimilarityIndex = request.app.state.index
    index.update(
        [IndexedArticle(id=a.id, title=a.title, text=a.text, tags=tuple(a.tags)) for a in body.articles],
        full=body.full,
    )
    current = index.articles()
    request.app.state.tags.set_platform(
        (d.document() for d in current),
        (t for d in current for t in d.tags),
    )
    # n = articles indexed by this call (the whole set when full=true)
    return ReindexResponse(indexed=len(body.articles))


SUMMARY_STATUS = {"quota": 429, "rejected": 502, "bad_output": 502}


@app.post("/summarise", response_model=Summary, dependencies=protected)
def summarise_article(body: SummariseRequest) -> Summary:
    """Optional helper (docs/06 §10). Never called by the classifier or the workflow."""
    try:
        return summarise(get_provider(), body.title, body.text)
    except SummaryError as error:
        log.warning("summary failed: %s", error.kind)
        raise HTTPException(SUMMARY_STATUS.get(error.kind, 503), error.kind) from None
