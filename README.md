# PDF format compliance checker

Checks a submission PDF against the formatting requirements in a conference's
Call for Papers, with one profile per conference in `conferences/`, on its
template's layout in `templates/` (USENIX, Springer LNCS). The web page and
the command line offer the newest year of each series there, USENIX Security
by default, and a series name picks it (`dimva`); the command line also
takes an earlier year (`sec26`), to check its published proceedings against.

The same code runs for authors and chairs.

- **Browser**: pick the conference (or link to `?conf=dimva`, and add
  `&mode=camera-ready` for final papers) and drop your
  PDF on the page, or several PDFs for an overview of the batch. Runs fully
  client-side (MuPDF WebAssembly in a Web Worker): the PDF never leaves your
  machine.
- **CLI** (Node 18+, nothing to install):

  ```
  node cli.js paper.pdf            # exit 0 = clean, 1 = warnings only, 2 = errors
  node cli.js *.pdf --json         # batch mode, one JSON line per file
  node cli.js paper.pdf --conf=dimva
  node cli.js paper.pdf --camera-ready   # the rules for final papers
  ```

- Local hosting: any static file server in the repo root, e.g.
  `python3 -m http.server`.

## Checks

Layout, against the template (`templates/`):

- `page-size`, `text-block`: paper size and text block.
- `url`: unbreakable URLs running into the margin or across the gutter.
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

## Adding a conference

A conference's profile, `conferences/<id>.js`, holds what its call for
papers says, on top of a template's layout (`templates/`) or of its series'
profile, which holds what the series' years share:

```js
// conferences/sec27.js
export default {
  base: "sec",                  // conferences/sec.js: template "usenix", ...
  name: "USENIX Security '27",
  cfp: "https://www.usenix.org/conference/usenixsecurity27/call-for-papers",
  sections: [
    { id: "open-science", title: "Open Science", required: true },
    { id: "ethics", title: "Ethical Considerations", match: /ethic/i },
  ],
};
```

Copy the profile of a year of the same series, or of a conference on the
same template, to `conferences/<series><yy>.js` and change what the call
says: nothing else needs a change. `conferences/index.js` documents every
field (page limits, sections, final papers, posters) and reports a
misspelled one. A new template (e.g. IEEE) needs its own file in
`templates/`, with sizes measured on a PDF the template produces, and test
cases in `tests/unit/<template>/`.

## Source code organization

```
.
├── checker.js       checks
├── templates/       each template's layout, measured on its output
├── conferences/     each conference's rules (page limits, sections, ...)
├── cli.js           command-line front end
├── index.html       web front end (+ ui.js, style.css, worker.js)
├── vendor/mupdf/    pinned unmodified MuPDF.js WASM build (AGPL)
└── tests/           made-up LaTeX papers on each template (unit/), and the
                     published proceedings of earlier years (proceedings/)
```
