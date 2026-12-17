#!/usr/bin/env bash
# Compile every <template>/sources/*.tex (beside this script) into
# <template>/pdfs/<name>.pdf.
#
# Requires pdflatex + latexmk (TeX Live) with the packages listed in
# tests/README.md. Each official template lives in <template>/template/ and
# is put on TEXINPUTS, so the sources compile exactly like an author's
# paper.
set -euo pipefail
cd "$(dirname "$0")"
export TEXINPUTS="./template:"
export SOURCE_DATE_EPOCH=0   # reproducible PDFs
for dir in */; do
  [ -d "$dir/sources" ] || continue
  # build from inside the template's directory, so every path LaTeX sees
  # (and so every PDF) is the same as for a single-template tree
  (cd "$dir"
  mkdir -p pdfs build
  for src in sources/*.tex; do
    name=$(basename "$src" .tex)
    echo "== $dir$name"
    # a source may ask for another engine than pdfLaTeX: "% engine: lualatex"
    engine=$(sed -n 's/^% engine: /-/p' "$src" | head -1)
    latexmk "${engine:--pdf}" -interaction=nonstopmode -halt-on-error \
            -output-directory=build "$src" > "build/$name.log.txt" 2>&1 \
      || { echo "BUILD FAILED; last lines of log:"; tail -30 "build/$name.log.txt"; exit 1; }
    cp "build/$name.pdf" pdfs/
  done
  echo "OK: $(ls pdfs/*.pdf | wc -l) PDFs in tests/unit/${dir}pdfs/")
done
