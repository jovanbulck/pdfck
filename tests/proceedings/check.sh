#!/bin/sh
# Check every paper of a published proceedings volume in camera-ready mode:
# published papers should pass, so findings hint at false positives.
#
#   tests/proceedings/check.sh volume.pdf conf outdir
#
# Splits the volume into <outdir>/papers/*.pdf with the splitter for the
# conference's template, split-<template>.sh (skipped when they are there
# already), checks each paper against the conference's profile,
# and writes one JSON line per paper to <outdir>/report.jsonl and one
# "paper level rule pages" line per finding to <outdir>/findings.txt, to
# diff against <conf>.expected. Needs jq, and what the splitter needs.
set -eu
export LC_ALL=C   # sort bytewise, as the .expected files are, on any machine
vol=$1
conf=$2
out=$3
here=$(dirname "$0")
template=$(node --input-type=module -e '
  const { profileFor } = await import(process.argv[1]);
  console.log(profileFor(process.argv[2]).template);' \
  "$(realpath "$here/../../checker.js")" "$conf")
[ -d "$out/papers" ] || "$here/split-$template.sh" "$vol" "$out"

# exit codes 1/2 just mean findings
find "$out/papers" -name '*.pdf' | sort |
  xargs -n 20 -P "$(nproc)" node "$here/../../cli.js" --conf="$conf" \
        --camera-ready --json > "$out/report.jsonl" || true

# one "paper level rule pages" line per finding, to diff against the last run
jq -r '(.file | split("/")[-1] | rtrimstr(".pdf")) as $paper | .findings[] |
       ([.pages[]?, .boxes[]?[0], (.page | values)] | unique | map(tostring)
        | join(",")) as $pages |
       "\($paper) \(.level) \(.rule) p.\(if $pages == "" then "-" else $pages end)"' \
  "$out/report.jsonl" |
  sort > "$out/findings.txt"
cut -d" " -f2,3 "$out/findings.txt" | sort | uniq -c | sort -rn
