# Test suite

Two kinds of tests, each directory with its scripts:

- `unit/`: made-up LaTeX papers on each template, each with one deviation
  (one rule at work), and the outcome the checker must report.
- `proceedings/`: the published papers of earlier years, and what the
  checker reports on them: published papers should pass, so a finding hints
  at a false positive.

## Unit tests

One directory per template, named after its layout in `templates/`, with
one `.tex` + compiled `.pdf` per case, built on the official template
(vendored in `<template>/template/`) with `lipsum` filler, and checked
against the conference its `expected.json` names (`conf`):

- `usenix/`: the [USENIX Security '27 template](https://www.usenix.org/sites/default/files/usenixsecurity2027_latex_templates.zip),
  and the [artifact evaluation badges](https://secartifacts.github.io/usenixsec2027/appendix/usenix-security-27-badges.zip) (`usenixbadges.sty`)
- `lncs/`: Springer's [LNCS template](https://www.springer.com/gp/computer-science/lncs/conference-proceedings-guidelines) (`llncs.cls` 2.25)

Each source's header comment states what it tests and the expected outcome; the name states the expectation:

- `good-*`: must report zero findings
- `warn-*`: passes with specific warning(s)
- `bad-*` : must fail with the named error

**Note.** The `*-squeeze-*` cases have no `.tex` source: they come from USENIX Security 2026
[disallowed squeezing examples](https://www.usenix.org/sites/default/files/disallowed-squeezing-examples.pdf)
deck, split one PDF per variant, with the deck's red banner labels redacted
out so only the trick itself is measured.

```
node unit/run-tests.js        # checker vs committed PDFs (no LaTeX needed)
unit/build.sh                 # recompile from source (needs TeX Live)
```

Adding a case: copy `<template>/sources/good-baseline.tex`, introduce exactly
one deviation (document it in the header), build, verify with `cli.js`, add to
`<template>/expected.json`, run the suite, commit the `.tex` (CI commits the
`.pdf`).
A source that needs another engine than pdfLaTeX names it in a line
`% engine: lualatex` (as `latexmk -lualatex`).
A case with `"cameraReady": true` is checked against the conference's rules
for final papers; a PDF may appear twice, once in each mode.
The cases are short papers, so the runner turns the short-body warning off
(`pages.minBody: 0`) unless a case sets it in its `rules`, which override the
conference profile for that case (its page limits one by one).

PDFs are committed so the suite runs anywhere; CI rebuilds them from
source on every push and commits refreshed PDFs whenever a source changed,
then runs the checker against the fresh build.

## Published proceedings

```
proceedings/check.sh volume.pdf sec26 out
```

checks every paper of a proceedings volume in camera-ready mode, against
that year's rules (`conferences/sec26.js`): it splits the volume with
`proceedings/split-<template>.sh` (needs qpdf, jq, perl; pdftotext for LNCS)
and writes `out/findings.txt`. CI runs it on each volume below and diffs
the findings against its `proceedings/<volume>.expected`. The volumes are
not in this repository: CI downloads them from release assets of the private repository
`jovanbulck/pdfck-data` (secret `PROCEEDINGS_TOKEN`, a token that can only
read that repository), on pushes only. To run the checks locally, get the
volumes from their publishers:

- USENIX Security '26: the [full proceedings](https://www.usenix.org/sites/default/files/sec26_full_proceedings.pdf) (open access)
- uASC '26: the nine full papers linked from its [program](https://uasc.cc/2026/program.html) (open access), combined into one PDF with a bookmark per paper (`uasc26-<author>`), as `split-usenix.sh` expects
- DIMVA 2025: Springer LNCS, [Part I](https://link.springer.com/book/10.1007/978-3-031-97620-9) and [Part II](https://link.springer.com/book/10.1007/978-3-031-97623-0) (copyrighted; never commit them, nor text from them)
