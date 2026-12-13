# 06 · AI Component: Content Classification & Recommendation

Covers FR-07.4, FR-08.3, FR-11 and NFR-10. Following the brief, this is the **one** primary AI feature; it assists writers and never makes editorial decisions.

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
- `/reindex` is called by the API at start-up (full) and on each publish (one article).
- `/related` returns the top-k by cosine similarity, excluding the article itself and anything below a 0.10 score.
- **Fallback (NFR-09):** if the AI service is down, the API returns published articles sharing the most tags, then same category, newest first.

## 5. Integration rules (NFR-10)

- The AI service has **no database credentials** and only exposes `/classify`, `/related`, `/reindex`, `/health` behind an internal token.
- Suggestions are shown as chips in the writer's right rail: **Use category**, each tag as an add chip, **Dismiss**. Nothing is applied automatically.
- Writers can always choose any category or tag manually.
- No workflow endpoint (review, publish) calls the AI service. AI output is visible to editors as context only ("AI suggested: Technology, 87%").
- Calls time out after 3 s; failures are logged and surfaced as a calm, non-blocking message.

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

See [04-api.md §13](04-api.md#13-internal-ai-service-contract-not-public).

## 8. Running it

```powershell
cd ai-service
python -m venv .venv; .venv\Scripts\Activate.ps1
pip install -r requirements.txt
python training/train.py      # writes models/classifier.joblib
python training/evaluate.py   # writes reports/
uvicorn app.main:app --port 8000
```

## 9. Stretch upgrade

Replace TF-IDF features with `sentence-transformers/all-MiniLM-L6-v2` embeddings + Logistic Regression for classification, and embeddings for related articles. Keep the same evaluation script and only switch if macro F1 improves on the same test split.
