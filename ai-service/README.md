# Sonder AI service

FastAPI + scikit-learn service that **suggests** a category, tags and related articles (FR-11, NFR-10). It has no database access and never decides anything; the API calls it and the writer chooses what to apply. Spec: `docs/06-ai-component.md`; contract: `docs/04-api.md` §14.

## Setup (Windows, PowerShell)

Tested with Python 3.15.3 (binary wheels exist for every dependency, nothing is compiled).

```powershell
cd ai-service
py -3.15 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt   # requirements.txt alone runs the service
copy .env.example .env      # then set AI_SERVICE_TOKEN to the same value as backend/.env
```

## Data, training, evaluation

```powershell
# 1. Optional, needs your go-ahead: read the licence note, then download the BBC News dataset
python training/download_data.py                    # prints source + licence only
python training/download_data.py --accept-licence   # downloads into data/bbc/

# 2. Train: uses data/bbc/ if present, else the bundled sample corpus (data/sample/)
python training/train.py        # -> models/classifier.joblib, models/metadata.json, models/tag_df.joblib

# 3. Evaluate against baselines on the same split
python training/evaluate.py     # -> reports/evaluation.md, reports/confusion_matrix.png, reports/metrics.csv
```

Without the BBC data the model is a small demo model and the report says "sample corpus — not the final evaluation". See `data/README.md`.

Model: TF-IDF (1–2-grams, sublinear tf, English stop words) → Logistic Regression. Stratified 80/20 split (seed 42); 5-fold CV on the training split picks `C` ∈ {1, 10, 100} and n-grams ∈ {(1,1), (1,2)} by macro F1. The saved pipeline is the one fitted on the training split, so the held-out scores describe exactly the deployed model. (scikit-learn ≥ 1.10 calls the parameter `alpha = 1/C`; the scripts translate.)

## Run

```powershell
uvicorn app.main:app --port 8000
```

The model is loaded once at start-up; if it is missing, start-up fails with a message telling you to run `training/train.py`.

| Method | Path | Auth | Body → response |
|--------|------|------|-----------------|
| GET | `/health` | none | → `{status, model_version}` |
| POST | `/classify` | token | `{title, text}` → `{model_version, category: {label, confidence}, alternatives: [{label, confidence}] (next 3), tags: [str] (≤ 5, title-cased)}` |
| POST | `/related` | token | `{article_id?, title, text, k=4}` → `{items: [{article_id, score}]}` — excludes `article_id`, drops scores < 0.10 |
| POST | `/reindex` | token | `{articles: [{id, title, text, tags}], full?: false}` → `{indexed: n}` — `full: true` replaces the index, otherwise upsert by id; `n` = articles in this call |
| POST | `/summarise` | token | `{title, text}` → `{summary, key_points, model, truncated}` — optional, see below |

- Token: header `X-Internal-Token` must equal `AI_SERVICE_TOKEN` (constant-time compare), else **401**.
- Limits: title ≤ 300 chars, text ≤ 100,000 chars, title or text non-empty; `k` 1–20 → otherwise **422**.
- Confidences are the model's real probabilities; the API/UI applies the 0.45 low-confidence threshold.
- The related-article index lives in memory: the API sends a full `/reindex` at start-up and one article on each publish.
- Tags (docs/06 §3): top 15 uni/bi-gram terms by TF-IDF (IDF from the training corpus + indexed articles); terms matching an existing tag from the indexed articles (exact slug or plural match) come first; numbers, month names and terms < 3 chars dropped; at most 5.

## Environment

| Variable | Required | Default | Purpose |
|----------|----------|---------|---------|
| `AI_SERVICE_TOKEN` | yes | — | Shared secret with the API. Unset → every protected call is 401 |
| `GROQ_API_KEY` | no | — | Turns on `/summarise`. Unset → that endpoint answers 503, the rest is unaffected |
| `GROQ_MODEL` | no | `openai/gpt-oss-120b` | Model for summaries |
| `SUMMARY_PROVIDER` | no | `groq` | Which class in `PROVIDERS` (`app/summary.py`) writes summaries |
| `MODEL_DIR` | no | `ai-service/models` | Where the trained model is loaded from (a relative path is read from `ai-service/`; the hosted service uses `models-sample`) |

Values can be set in the shell or in `ai-service/.env` (real environment variables win).

## Optional summaries

`app/summary.py` asks a hosted model for a short summary when an editor requests one (docs/06 §10). It is separate from the classifier and uses only the standard library.

```powershell
.venv\Scripts\python check_groq.py    # checks the key, model and account limits; sends one made-up sentence
```

Errors: 503 `not_configured` or `unavailable`, 429 `quota`, 502 `rejected` or `bad_output`. Tests use a local fake server and drop any real key, so they never call Groq.

## Tests

```powershell
python -m pytest -q
```

Tests train a small model on the sample corpus in a temp folder, so they never need the BBC data or touch `models/`.
