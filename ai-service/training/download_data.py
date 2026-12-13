"""Download the BBC News dataset into data/bbc/ (folder per label, one .txt per article).

Source: D. Greene and P. Cunningham, "Practical Solutions to the Problem of Diagonal
Dominance in Kernel Document Clustering", ICML 2006. Published by the Machine Learning
Group, University College Dublin:
    page: http://mlg.ucd.ie/datasets/bbc.html
    file: http://mlg.ucd.ie/files/datasets/bbc-fulltext.zip   ("raw text files", ~2.8 MB)

2,225 articles from the BBC News website (2004-2005), labels: business, entertainment,
politics, sport, tech.

Licence note: the dataset page says the files are made available for non-commercial and
research purposes only, that all rights (including copyright) in the original articles
belong to the BBC, and asks users to cite the paper above. Check the page yourself before
downloading; the files are git-ignored and must not be redistributed with this project.

Nothing is downloaded unless you pass --accept-licence:

    python training/download_data.py                   # prints source and licence only
    python training/download_data.py --accept-licence  # downloads and extracts to data/bbc/
"""
from __future__ import annotations

import argparse
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

PAGE_URL = "http://mlg.ucd.ie/datasets/bbc.html"
ZIP_URL = "http://mlg.ucd.ie/files/datasets/bbc-fulltext.zip"
LABELS = ("business", "entertainment", "politics", "sport", "tech")
TARGET = Path(__file__).resolve().parents[1] / "data" / "bbc"
MAX_BYTES = 20 * 1024 * 1024  # the archive is ~2.8 MB; refuse anything absurdly large

LICENCE = (
    "BBC News dataset (Greene & Cunningham, ICML 2006), Machine Learning Group, UCD.\n"
    f"  Source page: {PAGE_URL}\n"
    f"  Archive:     {ZIP_URL}\n"
    "  Licence: for non-commercial and research purposes only; all rights in the original\n"
    "  articles, including copyright, belong to the BBC. Cite the ICML 2006 paper.\n"
    "  Files are git-ignored (data/bbc/) and must not be redistributed."
)


def extract(archive: bytes, target: Path) -> int:
    """Extract only bbc/<label>/<name>.txt members, flattening to target/<label>/<name>.txt."""
    count = 0
    with zipfile.ZipFile(io.BytesIO(archive)) as zf:
        for info in zf.infolist():
            parts = Path(info.filename).parts
            if info.is_dir() or len(parts) != 3 or parts[1] not in LABELS:
                continue
            name = Path(parts[2]).name  # no path components can escape target
            if not name.endswith(".txt"):
                continue
            out = target / parts[1] / name
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(zf.read(info))
            count += 1
    return count


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--accept-licence", action="store_true",
                    help="confirm you have read the licence note and want to download")
    args = ap.parse_args(argv)

    print(LICENCE)
    if not args.accept_licence:
        print("\nNot downloading. Re-run with --accept-licence to download into", TARGET)
        return 0
    if TARGET.exists() and any(TARGET.glob("*/*.txt")):
        print(f"\n{TARGET} already has documents; delete it first to download again.")
        return 0

    print(f"\nDownloading {ZIP_URL} ...")
    req = urllib.request.Request(ZIP_URL, headers={"User-Agent": "sonder-ai-service/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        print("Archive is larger than expected; aborting.", file=sys.stderr)
        return 1
    n = extract(data, TARGET)
    print(f"Extracted {n} articles into {TARGET}")
    if n < 2000:
        print("Warning: expected about 2,225 articles.", file=sys.stderr)
    print("Next: python training/train.py && python training/evaluate.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
