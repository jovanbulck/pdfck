#!/bin/sh
# Split a Springer LNCS proceedings volume into its papers (see check.sh):
#
#   tests/proceedings/split-lncs.sh volume.pdf outdir
#
# The papers are found from the volume's contents pages (its bookmarks are
# unreliable), whose links name printed pages that the page labels map to
# volume pages. The contents may also list the companion volume's papers,
# linked the same way, so an entry counts only if its page starts with its
# title. A paper ends before the next entry (the last is the author index),
# leaving out a session's divider page, and is named after its first
# author's surname: <outdir>/papers/<surname>.pdf. The volume's pages are
# trimmed to 155 x 235 mm with mirrored margins; each goes back on a letter
# page where the LNCS template puts the block. Needs qpdf, jq, perl and
# pdftotext.
set -eu
vol=$1
out=$2
mkdir -p "$out/papers"
text() { pdftotext -layout -f "$1" -l "$1" "$vol" - 2>/dev/null; }
key() { tr -cd '[:alnum:]' | tr '[:upper:]' '[:lower:]' | cut -c1-20; }

# "page printed author" per contents entry (title, author line), page order
qpdf --json=2 --json-key=pages --json-key=qpdf "$vol" |
  jq -r '. as $d | [.pages[] | .label["/P"] // "" | sub("^u:"; "")] as $labels
    | range(0; $d.pages | length) as $i
    | select($labels[$i] | test("^[0-9]+$") | not)   # the front matter
    | [($d.qpdf[1]["obj:" + $d.pages[$i].object].value["/Annots"] // [])[]
       | $d.qpdf[1]["obj:" + .].value
       | select((.["/Dest"] // "") | test("^u:page\\.[1-9]"))
       | {n: (.["/Dest"] | sub("^u:page\\."; "")),
          t: ((.["/Contents"] // "") | sub("^u:"; ""))}]
    | unique_by(.n)[] | . as $e | ($labels | index($e.n)) as $p | select($p)
    | "\($i + 1) \(.n) \($p + 1) \(.t)"' |
  while read -r toc n page title; do
    case $(text "$page" | key) in "$(echo "$title" | key)"*) ;; *) continue; esac
    author=$(text "$toc" | awk -v n="$n" 'f && NF { print; exit }
               $NF == n && /\. \./ { f = 1 }' |
             sed 's/^ *//; s/,.*//; s/ and .*//; s/.* //' |
             tr '[:upper:]' '[:lower:]')
    echo "$page $n $author"
  done | sort -n > "$out/entries"

paper() {  # first last odd name
  qpdf --empty --pages "$vol" "$1-$2" -- "$out/trimmed.pdf"
  qpdf --qdf --object-streams=disable "$out/trimmed.pdf" "$out/qdf.pdf"
  # shift the page boxes: the block starts 62.2 pt lower and 81.2 pt (odd
  # printed page) or 95.4 pt (even) further right on the letter page
  perl -0pi -e 'my $odd = '"$3"'; s{(%% Page (\d+)\n(?:(?!%% Page ).)*)}{
      my ($page, $n) = ($1, $2);
      my $dx = ($n % 2 == $odd) ? 81.2 : 95.4;
      $page =~ s{/(Crop|Media)Box \[\s*0(?:\.0)?\s+0(?:\.0)?\s+[\d.]+\s+([\d.]+)\s*\]}{
        my $y = $2 + 62.2 - 792;
        sprintf "/%sBox [ %.2f %.2f %.2f %.2f ]", $1, -$dx, $y, 612 - $dx, $y + 792
      }ge; $page }gse' "$out/qdf.pdf"
  fix-qdf "$out/qdf.pdf" > "$out/papers/$4.pdf"
}

first=
while read -r page n name; do
  if [ -n "$first" ]; then
    last=$((page - 1))
    while [ "$(text "$last" | tr -d '[:space:]' | wc -c)" -lt 40 ]; do
      last=$((last - 1))   # a session's divider page
    done
    paper "$first" "$last" $((printed % 2)) "${author:-p$first}"
  fi
  first=$page printed=$n author=$name
done < "$out/entries"
rm -f "$out/entries" "$out/trimmed.pdf" "$out/qdf.pdf"
