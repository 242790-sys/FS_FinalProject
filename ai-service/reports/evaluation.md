# AI component evaluation

- **Dataset:** BBC News dataset (data/bbc/)
- **Documents:** 2225 (1780 train / 445 test), labels: business, entertainment, politics, sport, tech
- **Split:** stratified 80/20, random_state=42
- **Chosen model:** TF-IDF (n-grams (1, 1), sublinear tf, English stop words) + Logistic Regression, C=10 — chosen by 5-fold CV (macro F1) on the training split
- **Generated:** 2026-12-13 14:17 UTC

## 1. Model comparison (same test split)

| Model | Accuracy | Macro precision | Macro recall | Macro F1 |
|-------|---------:|----------------:|-------------:|---------:|
| Majority class | 0.229 | 0.046 | 0.200 | 0.075 |
| Multinomial Naive Bayes | 0.989 | 0.989 | 0.988 | 0.988 |
| Logistic Regression (chosen; C=10, ngrams=(1, 1)) | 0.989 | 0.988 | 0.989 | 0.988 |
| Logistic Regression + sigmoid calibration (deployed) | 0.989 | 0.988 | 0.989 | 0.988 |
| Linear SVM | 0.991 | 0.991 | 0.992 | 0.991 |

All baselines use the same TF-IDF features as the chosen model; Linear SVM uses C=1.

## 2. Per-class results (Logistic Regression)

| Class | Precision | Recall | F1 | Support |
|-------|----------:|-------:|---:|--------:|
| business | 1.000 | 0.980 | 0.990 | 102 |
| entertainment | 0.975 | 1.000 | 0.987 | 77 |
| politics | 0.988 | 0.964 | 0.976 | 84 |
| sport | 0.990 | 1.000 | 0.995 | 102 |
| tech | 0.988 | 1.000 | 0.994 | 80 |

## 3. Confusion matrix (Logistic Regression)

![Confusion matrix](confusion_matrix.png)

Rows are true labels, columns predicted labels.

| true \ predicted | business | entertainment | politics | sport | tech |
|---|---:|---:|---:|---:|---:|
| business | 100 | 0 | 1 | 1 | 0 |
| entertainment | 0 | 77 | 0 | 0 | 0 |
| politics | 0 | 2 | 81 | 0 | 1 |
| sport | 0 | 0 | 0 | 102 | 0 |
| tech | 0 | 0 | 0 | 0 | 80 |

## 4. Top 10 terms per class (highest Logistic Regression weights)

| Class | Terms |
|-------|-------|
| business | bank, shares, firm, company, market, economic, economy, financial, growth, investment |
| entertainment | film, music, singer, tv, band, album, star, award, films, stars |
| politics | party, mr, labour, government, blair, secretary, minister, election, mps, police |
| sport | club, match, cup, win, season, coach, game, injury, team, players |
| tech | computer, online, technology, software, users, digital, people, net, use, games |

## 5. Confidence and the low-confidence threshold

Plain Logistic Regression on TF-IDF is **under-confident**: its top probability is lower than its real hit rate, so a fixed 0.45 cut-off flagged many correct suggestions as "not confident". The deployed model therefore wraps the same pipeline in sigmoid (Platt) calibration fitted on 5-fold out-of-fold scores (`CalibratedClassifierCV(ensemble=False)`: one LR fitted on the whole training split, so labels and the scores in §1 do not change; only the probabilities do).

| Expected calibration error (10 bins) | Uncalibrated LR | Calibrated (deployed) |
|---|---:|---:|
| Training split, 5-fold out-of-fold | 0.113 | 0.012 |
| Held-out test split | 0.089 | 0.008 |

**Threshold rule (fixed before looking at the test split):** smallest threshold on a 0.05 grid whose kept suggestions are >= 99% accurate, measured on 5-fold out-of-fold predictions on the training split of the calibrated model. A suggestion shown as confident should be wrong at most about 1 time in 100; below the threshold the UI shows the alternatives instead ("No confident category suggestion").

**Chosen threshold: 0.65** (backend `AI_LOW_CONFIDENCE` default; also exposed as `recommended_threshold` by `GET /health`).

Validation (out-of-fold, training split) — calibrated probabilities:

| Threshold | Coverage (kept) | Accuracy of kept | Accuracy of flagged | Flagged |
|---:|---:|---:|---:|---:|
| 0.30 | 1.000 | 0.982 | — | 0 |
| 0.35 | 0.999 | 0.982 | 0.500 | 2 |
| 0.40 | 0.999 | 0.982 | 0.500 | 2 |
| 0.45 | 0.998 | 0.983 | 0.500 | 4 |
| 0.50 | 0.996 | 0.984 | 0.429 | 7 |
| 0.55 | 0.990 | 0.987 | 0.412 | 17 |
| 0.60 | 0.982 | 0.990 | 0.545 | 33 |
| 0.65 **←** | 0.971 | 0.993 | 0.615 | 52 |
| 0.70 | 0.967 | 0.994 | 0.603 | 58 |
| 0.75 | 0.961 | 0.996 | 0.623 | 69 |
| 0.80 | 0.951 | 0.997 | 0.690 | 87 |
| 0.85 | 0.938 | 0.996 | 0.754 | 110 |
| 0.90 | 0.917 | 0.998 | 0.804 | 148 |

For comparison, the same rule on *uncalibrated* out-of-fold probabilities:

| Threshold | Coverage (kept) | Accuracy of kept | Flagged |
|---:|---:|---:|---:|
| 0.30 | 0.997 | 0.985 | 5 |
| 0.35 | 0.993 | 0.986 | 13 |
| 0.40 | 0.987 | 0.988 | 24 |
| 0.45 | 0.976 | 0.991 | 42 |
| 0.50 | 0.964 | 0.994 | 65 |
| 0.55 | 0.946 | 0.995 | 97 |
| 0.60 | 0.927 | 0.996 | 129 |
| 0.65 | 0.903 | 0.998 | 172 |
| 0.70 | 0.875 | 0.999 | 223 |
| 0.75 | 0.839 | 0.999 | 286 |
| 0.80 | 0.785 | 0.999 | 382 |
| 0.85 | 0.720 | 1.000 | 499 |
| 0.90 | 0.611 | 1.000 | 693 |

On BBC-like (in-distribution) text the same rule on uncalibrated probabilities would pick 0.45 (coverage 97.6%), a similar operating point. What calibration adds is that the percentage shown to writers and editors ("AI suggested: Technology, 87%") now means what it says, and the cut-off sits where the numbers say it should rather than at a guessed value.

**Check on the held-out test split** (n=445, not used to choose anything): at 0.65, 436 suggestions kept (98.0%) with accuracy 0.995; 9 flagged (accuracy 0.667).

**Limits.** The BBC data has five topics only. An article about a topic the model never saw (health, science) is out of distribution: calibration on BBC cannot promise how confident the model is there, which is exactly when the threshold and the writer's own choice matter.


## 6. Live metrics

Category and tag acceptance rates are measured in the running platform (admin page `/admin/ai`), not by this script.
