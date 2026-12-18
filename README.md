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

Layout, against the template:

- `page-size`, `text-block`: paper size and text block.
- `font-size`, `font-family`, `leading`: the body text.
- `abstract-size`, `caption-size`, `heading-size`, `paragraph-size`,
  `refs-size`: the other text sizes.
- `two-column`, `column-sep`, `one-column`: the columns.
- `heading-space`, `title-space`, `front-matter`: whitespace removed around
  headings, below the title or from the title area.

The call for papers, from the conference's profile (`conferences/`):

- `anonymity`, `metadata`: author names in the paper or its PDF metadata.
- `page-limit`: body, bibliography, appendices and total pages.
- One check per section the call names, e.g. `open-science`.
- Final papers: `authors` named, `page-numbers` suppressed.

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
