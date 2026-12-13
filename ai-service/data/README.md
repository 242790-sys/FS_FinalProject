# Data

## Training set: BBC News dataset (not included)

| | |
|---|---|
| Name | BBC News dataset ("bbc", raw text files) |
| Authors | D. Greene and P. Cunningham, *Practical Solutions to the Problem of Diagonal Dominance in Kernel Document Clustering*, ICML 2006 |
| Source page | http://mlg.ucd.ie/datasets/bbc.html (Machine Learning Group, University College Dublin) |
| Archive | http://mlg.ucd.ie/files/datasets/bbc-fulltext.zip |
| Size | 2,225 articles from the BBC News website, 2004–2005 |
| Labels | business, entertainment, politics, sport, tech |
| Licence | **[TO CONFIRM on the source page before use]** — stated there as available for non-commercial and research purposes only; all rights in the original articles, including copyright, belong to the BBC; cite the paper above. Do not commit or redistribute the files (`data/bbc/` is git-ignored). |
| Downloaded on | **[fill in]** |

Download (only after you have read the licence note and agree to it):

```powershell
cd ai-service
.venv\Scripts\python.exe training/download_data.py                   # prints source + licence, downloads nothing
.venv\Scripts\python.exe training/download_data.py --accept-licence  # downloads and extracts to data/bbc/
```

## Expected layout

One folder per label, one plain-text article per file (UTF-8 or Latin-1; the BBC files put the headline on the first line):

```
data/
├── bbc/                 # downloaded, git-ignored
│   ├── business/001.txt …
│   ├── entertainment/…
│   ├── politics/…
│   ├── sport/…
│   └── tech/…
└── sample/              # bundled, same layout
```

`training/train.py` and `training/evaluate.py` use `data/bbc/` when it contains documents, otherwise `data/sample/`. The dataset used is recorded in `models/metadata.json` and at the top of `reports/evaluation.md`.

## Sample corpus (`data/sample/`)

80 short news-style paragraphs (16 per label) written for this project; no third-party text. It exists so the tests and a demo model work without downloading anything. It is far too small for a meaningful evaluation; reports produced from it are marked "sample corpus — not the final evaluation".
