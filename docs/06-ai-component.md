# 06 · AI Component: Content Classification & Recommendation

Covers FR-07.4, FR-08.3, FR-11 and NFR-10. Following the brief, this is the **one** primary AI feature; it assists writers and never makes editorial decisions. A small optional helper that summarises a story for editors is described separately in [§10](#10-optional-article-summary-for-editors).

## 1. What it does

| Stage | This project |
|-------|--------------|
| Input | Article title + plain-text body (HTML stripped server-side) |
| Model | TF-IDF (unigrams chosen by 5-fold CV, sublinear tf, English stop words) → Logistic Regression, probability-calibrated with `CalibratedClassifierCV` (sigmoid), scikit-learn `Pipeline` |
| Processing | Predict category probabilities; extract key terms for tags; compute cosine similarity against published articles |
| Output | 1 category + confidence, up to 3 alternatives, up to 5 tags, up to 4 related articles |
| Evaluation | Accuracy, macro precision, recall, F1, confusion matrix on a held-out test set; plus live acceptance rate |

**Why this model:** it trains in seconds on a laptop, is explainable (top-weighted words per class can be shown in the report), runs without a GPU, and is a strong baseline for news-style topic classification. A sentence-embedding model is listed as a stretch upgrade, compared against this baseline with the same metrics.

## 2. Data

<a id="categories"></a>
**Training set:** BBC News dataset (≈2,225 articles, 5 labels: business, entertainment, politics, sport, tech). Small, clean, public, and a good fit for article-length text. Document the exact source URL and licence in `ai-service/data/README.md`.

**Category alignment:** launch categories map 1:1 to model labels through `categories.ai_label`:

| Platform category | `ai_label` |
|-------------------|------------|
| Business | business |
| Entertainment | entertainment |
| Politics | politics |
| Sport | sport |
| Technology | tech |

Admins may add more categories later (e.g. Health, Science). A category with no `ai_label` is never suggested until the model is retrained with examples for it. As writers and editors finalise categories, `ai_suggestions.final_category_label` builds a platform-specific labelled set for retraining.

**Low confidence:** if top confidence < 0.65, the UI says "No confident category suggestion" and shows the alternatives instead of a recommendation. **[Decision: 0.65 is the smallest threshold at which out-of-fold accuracy on the kept suggestions is ≥ 99% on the training split (99.25% accuracy, 97.1% of suggestions kept); on the held-out test set 436 of 445 suggestions are kept at 99.5% accuracy — see `ai-service/reports/evaluation.md` §5]**

## 3. Tag suggestion

1. Fit TF-IDF over the training corpus + published platform articles.
2. For the new article, take the top 15 terms (uni- and bi-grams) by TF-IDF weight.
3. Prefer terms that match an existing tag slug (exact or lemma match) so the tag vocabulary stays tidy; then fill with new terms.
4. Drop numbers, names of months, and terms under 3 characters; return at most 5, title-cased for display and slugified for storage.

Example (from the brief): *"The Future of Artificial Intelligence in Healthcare"* → category **Technology**, tags **Artificial Intelligence**, **Healthcare**, **Machine Learning**.

## 4. Related articles

- The AI service keeps an in-memory TF-IDF matrix of all **published** articles (id, title, text, tags).
- `/reindex` is called by the API at start-up (full) and on each publish (one article). When the AI service restarts on its own, its `/health` reports `indexed: 0` and the API rebuilds the index in the background (at most once a minute).
- `/related` returns the top-k by cosine similarity, excluding the article itself and anything below a 0.10 score.
- **Fallback (NFR-09):** if the AI service is down, the API returns published articles sharing the most tags, then same category, newest first.

## 5. Integration rules (NFR-10)

- The AI service has **no database credentials** and only exposes `/classify`, `/related`, `/reindex`, `/summarise` (§10) and `/health`; all but `/health` need an internal token.
- Suggestions are shown as chips in the writer's right rail: **Use category**, each tag as an add chip, **Dismiss**. Nothing is applied automatically.
- Writers can always choose any category or tag manually.
- No workflow endpoint (review, publish) calls the AI service. AI output is visible to editors as context only ("AI suggested: Technology, 87%").
- Calls time out after 3 s (summaries: §10); failures are logged and surfaced as a calm, non-blocking message.

## 6. Evaluation plan

Script: `ai-service/training/evaluate.py` → `ai-service/reports/evaluation.md` + `confusion_matrix.png`.

1. Stratified 80/20 train/test split with a fixed random seed.
2. 5-fold cross-validation on the training split to choose `C` and n-gram range.
3. Compare against baselines on the same test split:
   - Majority class
   - Multinomial Naive Bayes
   - Logistic Regression (chosen model)
   - Linear SVM
4. Report for each: accuracy, macro precision, macro recall, macro F1; per-class precision/recall/F1 for the chosen model; confusion matrix.
5. Show the 10 highest-weighted terms per class as a sanity check that the model learned topic words.
6. **Live metrics** (admin page `/admin/ai`): category acceptance rate, tag acceptance rate (accepted ÷ suggested), and agreement between suggested and final category for submitted articles.

Report the numbers you actually get; do not quote expected values from other papers.

## 7. Service API

See [04-api.md §14](04-api.md#14-internal-ai-service-contract-not-public).

## 8. Running it

```powershell
cd ai-service
python -m venv .venv; .venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt   # requirements.txt alone runs the service
python training/train.py      # writes models/classifier.joblib
python training/evaluate.py   # writes reports/
uvicorn app.main:app --port 8000
```

## 9. Stretch upgrade

Replace TF-IDF features with `sentence-transformers/all-MiniLM-L6-v2` embeddings + Logistic Regression for classification, and embeddings for related articles. Keep the same evaluation script and only switch if macro F1 improves on the same test split.

## 10. Optional article summary for editors

In the review workspace an editor can press **Summarise story** to get two or three sentences and up to five key points. It is a reading aid: it gives no opinion on publishing, changes nothing, and the review works the same without it. The classifier (§1–§9) remains the primary AI feature and shares no code path with it.

| | |
|---|---|
| Model | `openai/gpt-oss-120b`, hosted by Groq, with a strict JSON answer |
| Where | `ai-service/app/summary.py` → `POST /summarise`; `backend/src/modules/ai/summary.service.ts`; `SummaryHelper` in the frontend |
| Who | Editors and admins, on any story except a draft |
| Runs | Only on a click. The result is stored and reused by every editor until the story changes |

**What leaves Sonder.** The title and plain text of that one story (the first 16,000 bytes, about 2,600 English words). No names, emails, comments, feedback or ids are added. Drafts are never sent. The panel tells the editor this before they click. Groq's terms (section 4.2, read on 20 December 2026) say inputs and outputs are not used for training. They are not kept by default, but can be held for up to 30 days to investigate faults or abuse unless Zero Data Retention is turned on under Data Controls in the Groq console.

**The key** is `GROQ_API_KEY` in `ai-service/.env` (git-ignored). Only the AI service reads it; the API, the browser and the logs never see it. Logs hold the model name, token count and error kind, never story text, the model's answer or a provider's error text.

**Limits.** The Groq account allows 100 requests a day and 8,000 tokens a minute (checked with `check_groq.py` on 20 December 2026).

| Limit | Default | Setting |
|-------|---------|---------|
| Summaries in 24 hours, all of Sonder | 40 | `AI_SUMMARY_DAILY_LIMIT` |
| Summaries in 24 hours, one editor | 10 | `AI_SUMMARY_USER_DAILY_LIMIT` |
| Attempts a minute, one editor | 5 | `THROTTLE_SUMMARY_LIMIT` |

A summary uses at most two requests, so 40 a day stays under 100. Summaries still being written count too, so sending many requests at once does not get past the limits. The count of those, like the per-minute limit, is kept in memory and assumes one API process. Failed attempts are not counted in the daily limits; if they use up Groq's own quota, Groq refuses and the editor sees the limit message.

**Failures.** Each request may take 15 s. A network error, 5xx or 429 is tried once more, after `Retry-After` when that is 5 s or less. A wrong key, a refused request or an unusable answer is not retried. Without a key, or with Groq or the whole AI service down, the panel shows a short message and everything else keeps working.

**Cost.** $0 on Groq's Free plan. Keep the account on that plan: on the paid plan the same model costs about $0.0024 per summary (about $0.10 a day at the default limit).

**Changing provider.** Add a class with `name`, `model` and `complete()` next to `GroqProvider`, register it in `PROVIDERS` and set `SUMMARY_PROVIDER`. Retries, the input limit, the prompt and the output check are shared. No backend or frontend change is needed.

**Known limits.** A language model can get a detail wrong, so the panel asks the editor to check it against the story. A story can contain text aimed at the model; the instructions tell it to ignore that, and the answer is only ever shown as plain text.
