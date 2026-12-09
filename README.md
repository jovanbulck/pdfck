# PDF format compliance checker

Checks a submission PDF against the formatting requirements in a conference's
Call for Papers, with one profile per conference in `conferences/`:

- `usenix27` (default): [USENIX Security '27](https://www.usenix.org/conference/usenixsecurity27/call-for-papers)
- `dimva27`: [DIMVA '27](https://www.dimva.org/dimva2027/#cfp) (Springer LNCS template)

The same code runs for authors and chairs.

- **Browser**: pick the conference (or link to `?conf=dimva27`, and add
  `&mode=camera-ready` for final papers) and drop your
  PDF on the page, or several PDFs for an overview of the batch. Runs fully
  client-side (MuPDF WebAssembly in a Web Worker): the PDF never leaves your
  machine.
- **CLI** (Node 18+, nothing to install):

  ```
  node cli.js paper.pdf            # exit 0 = clean, 1 = warnings only, 2 = errors
  node cli.js *.pdf --json         # batch mode, one JSON line per file
  node cli.js paper.pdf --conf=dimva27
  node cli.js paper.pdf --camera-ready   # the rules for final papers
  ```

- Local hosting: any static file server in the repo root, e.g.
  `python3 -m http.server`.

## Checks

The table lists the USENIX Security '27 rules; DIMVA '27 differs as follows
(thresholds in `conferences/dimva27.js`):

- `page-size`: U.S. letter or A4; `text-block`: the LNCS 12.2 × 19.3 cm block,
  with the running heads above it allowed; `font-family`: not checked.
- `abstract-size` / `caption-size`: 9 pt; `heading-size`: 12 / 10 / 10 pt;
  `paragraph-size`: not checked (LNCS labels are italic).
- `one-column` instead of `two-column` and `column-sep`: the layout must not
  look two-column, and no page may set text in two columns (multicol).
- `page-limit`: body ≤ 18 pages, then the bibliography ≤ 5 and the appendices
  (lettered sections) ≤ 2 pages, in either order, and a body under 9 pages
  warns; `refs-size`: the bibliography is at least 9 pt, and `leading` covers
  the appendices too.
- `text-block`: up to 3 body-size lines a page may reach 20 pt past the block
  (a word in an overfull `\hbox`, a wide list label).
- No required sections; front-matter and heading-space thresholds re-measured
  on the LNCS template.

Camera-ready mode checks final papers against each CFP's rules for them
(the `camera` fields of the profile). The anonymity checks run the other
way: `authors` errors when the author block is anonymized, empty, or the
template's placeholder, and `metadata` warns when the PDF metadata still
gives a blinded author. Further:

- USENIX Security '27: at most 20 pages in all, bibliography and appendices
  included, with no separate body limit; `page-numbers`: page numbers
  suppressed. Open Science stays required and Ethical Considerations
  encouraged.
- DIMVA '27: the CFP sets no separate limits for final papers, so its page
  budgets still apply.

| rule            | requirement (CFP)     | measured                                                                           | level                             |
|-----------------|-----------------------|------------------------------------------------------------------------------------|-----------------------------------|
| `page-size`     | U.S. letter           | page box 8.5" × 11" (± 2 pt)                                                       | ❌ error                          |
| `text-block`    | text block ≤ 7" × 9"  | the template's own 7" × 9" block (0.75" side margins, 1" top), the same window for every paper so a displaced block cannot take it along, + 3.5 pt at the left and top edge (a glyph's side bearing, microtype's protrusion) and 3.5 pt at the right and bottom (a protruding hyphen, a descender); a few scattered overflows (wide table, long URL/code line, bleeding graphic) warn, a systematic enlargement or displacement (most pages, or a page mostly outside) errors | ⚠️ warning (❌ error if systematic) |
| `font-size`     | 10 pt body text       | dominant char size on body pages ≥ 9.8 pt                                          | ❌ error (⚠️ < 9.9)               |
| `font-family`   | Times Roman           | dominant font is a Times variant                                                   | ❌ error                          |
| `abstract-size` | 10 pt abstract        | dominant size of the page-1 abstract is 10 pt (± 0.35)                             | ❌ error (⚠️ if larger)           |
| `caption-size`  | 10 pt float captions  | dominant size of the caption lines ("Figure 1: …", "Table 2. …")                    | ❌ error (larger is fine)         |
| `paragraph-size` | 10 pt run-in labels  | dominant size of the bold run-in `\paragraph` labels, beside body-size prose       | ❌ error (⚠️ if larger)           |
| `heading-size`  | template heading sizes | dominant size per numbered level: 12 / 12 / 10 pt for `\section` / `\subsection` / `\subsubsection` | ❌ error (⚠️ if larger)          |
| `leading`       | 12 pt leading         | dominant baseline distance ≥ 11.8 pt, per body page                                | ❌ error (⚠️ < 11.9)              |
| `two-column`    | two-column format     | ≥ 60 % of lines in one half-page, nothing crossing the gutter on page 1 below the title block (no stretched front matter, no two-column float); per body page, pages whose lines mostly cross it warn (a full-page float has no columns either), more than 3 of them errors | ❌ error                          |
| `column-sep`    | two-column format     | gutter between the columns ≥ 23.76 pt − 2 (the template's `\columnsep` is 0.33")                     | ❌ error                          |
| `heading-space` | no whitespace removal | ≥ 2 headings with < 10.5 pt above (template ~13.7 pt)                              | ❌ error                          |
| `title-space`   | no whitespace removal | whitespace below the page-1 title ≥ 20 pt (template ~30 pt)                        | ❌ error (⚠️ < 24)                |
| `front-matter`  | front matter not squeezed | page-1 body (abstract) starts ≥ 2.8" down (template reserves ~3.5"); above that, the fixed title area was reclaimed (an empty author block is fine) | ❌ error                          |
| `anonymity`     | anonymous submission  | author block has an "Anonymous…"-style marker; names, affiliations, e-mail flagged; an e-mail address or ORCID iD beside a blinded block, and self-citations ("our previous work", "In [3], we showed") warn | ❌ error (⚠️ contact details, self-citations) |
| `page-limit`    | body ≤ 13 pages       | body ends where the first appendix / References heading begins; must fit 13 pages (a heading at the top of page 14 = exactly 13 pages is fine; appendices don't count); a body under 7 pages, or no References heading, warns | ❌ error (⚠️ if no such heading, no References, or a short body) |
| `open-science`  | required appendix     | "Open Science" heading present                                                     | ❌ error                          |
| `ethics`        | encouraged appendix   | an "Ethics…"-style heading present                                                 | ⚠️ warning                        |
| `metadata`      | anonymous submission  | no author name in PDF metadata (a blinded field, e.g. "Anonymous", is fine)        | ❌ error                          |

Lines with < 5 visible characters (page numbers, listing gutters) are stray
marks: excluded from the text block, covered by the graphics check instead.

## Source code organization

```
.
├── checker.js       checks
├── conferences/     per-conference policy (thresholds, page limits)
├── cli.js           command-line front end
├── index.html       web front end (+ ui.js, style.css, worker.js)
├── vendor/mupdf/    pinned unmodified MuPDF.js WASM build (AGPL)
└── tests/           known-good/-bad PDF and LaTeX papers
```
