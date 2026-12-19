#!/bin/sh
# Split a USENIX Security proceedings volume into its papers (see check.sh):
#
#   tests/proceedings/split-usenix.sh volume.pdf outdir
#
# Splits the volume along its bookmarks (one per paper, under the session
# bookmarks) into <outdir>/papers/<author>.pdf, and strips the footer stamp
# USENIX adds to every page. Needs qpdf, jq and perl.
set -eu
# a damaged object qpdf repairs is a warning (exit 3), not a failure
qpdf() { command qpdf --warning-exit-0 "$@"; }
pdf=$1
out=$2
mkdir -p "$out/pages" "$out/papers"

# one file per page, read in a single pass
n=$(qpdf --show-npages "$pdf")
[ -e "$out/pages/p-$n.pdf" ] || qpdf --split-pages "$pdf" "$out/pages/p-%d.pdf"

# "first last name" per paper: a paper ends where the next one starts
qpdf --json=2 --json-key=outlines "$pdf" |
  jq -r '[.outlines[].kids[] | [.destpageposfrom1, .title]] | sort |
         .[] | "\(.[0]) \(.[1])"' |
  awk -v n="$n" 'NR > 1 { print first, $1 - 1, name }
                 { first = $1; name = $2 } END { print first, n, name }' |
while read -r first last name; do
  name=${name#*-}   # usenixsecurity26-<author>: <author>
  [ -e "$out/papers/$name.pdf" ] && continue
  # (qpdf pads page numbers to the width of the page count)
  qpdf --empty --pages $(seq -f "$out/pages/p-%0${#n}g.pdf" "$first" "$last") \
       -- "$out/stamped.pdf"
  # the stamp: two 9 pt lines ("USENIX Association", "35th USENIX Security
  # Symposium  NN", either order) at y = 27.35 and a 504 x 1 pt rule above
  qpdf --qdf --object-streams=disable "$out/stamped.pdf" "$out/qdf.pdf"
  perl -0pi -e 's{(?:q\s+BT\s+/\w+\s+9\s+Tf\s+[\d.]+\s+27\.35\s+Td\s+
                    \([^()]*USENIX[^()]*\)Tj\s+ET\s+Q\s+){2}
                  q\s+0\s+0\s+0\s+rg\s+54\s+44\s+504\s+1\s+re\s+f\s+Q\s*}{}gx' \
       "$out/qdf.pdf"
  fix-qdf "$out/qdf.pdf" > "$out/papers/$name.pdf"
done
rm -f "$out/stamped.pdf" "$out/qdf.pdf"
