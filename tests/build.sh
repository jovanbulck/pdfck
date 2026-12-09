#!/usr/bin/env bash
# Compile every tests/<conf>/sources/*.tex into tests/<conf>/pdfs/<name>.pdf.
#
# Requires pdflatex + latexmk (TeX Live) with the packages listed in
# tests/README.md. Each conference's official template lives in
# tests/<conf>/template/ and is put on TEXINPUTS, so the sources compile
# exactly like an author's paper.
set -euo pipefail
cd "$(dirname "$0")"
export TEXINPUTS="./template:"
export SOURCE_DATE_EPOCH=0   # reproducible PDFs
for conf in */; do
  [ -d "$conf/sources" ] || continue
  # build from inside the conference directory, so every path LaTeX sees
  # (and so every PDF) is the same as for a single-conference tree
  (cd "$conf"
  mkdir -p pdfs build
  for src in sources/*.tex; do
    name=$(basename "$src" .tex)
    echo "== $conf$name"
    # a source may ask for another engine than pdfLaTeX: "% engine: lualatex"
    engine=$(sed -n 's/^% engine: /-/p' "$src" | head -1)
    latexmk "${engine:--pdf}" -interaction=nonstopmode -halt-on-error \
            -output-directory=build "$src" > "build/$name.log.txt" 2>&1 \
      || { echo "BUILD FAILED; last lines of log:"; tail -30 "build/$name.log.txt"; exit 1; }
    cp "build/$name.pdf" pdfs/
  done
  echo "OK: $(ls pdfs/*.pdf | wc -l) PDFs in tests/${conf}pdfs/")
done
