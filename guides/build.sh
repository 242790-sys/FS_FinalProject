#!/bin/bash
# usage: bash build.sh <name>   (reads <name>.md, writes <name>.pdf)
set -e; cd "$(dirname "$0")"; n="$1"
pandoc "$n.md" -s --toc --toc-depth=2 --embed-resources --css guide.css --metadata lang=en -o "$n.html" --resource-path=.:..:../report --syntax-highlighting=tango
"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$(cygpath -w "$PWD/$n.pdf")" "file:///$(cygpath -m "$PWD/$n.html")" 2>/dev/null
rm -f "$n.html"; echo "built $n.pdf"
