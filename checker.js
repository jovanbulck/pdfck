// Format compliance checker for conference submissions.
//
// Measures the geometry of a submitted PDF against the CFP formatting
// requirements: every threshold is published in the conference's profile
// (conferences/, on its template's layout in templates/) and includes a
// generous tolerance.
//
// The same file runs in the browser (see worker.js) and under Node
// (see cli.js); in both cases the PDF is analyzed locally and never
// uploaded anywhere. PDF parsing is done by MuPDF (vendor/mupdf/, a
// pinned, unmodified copy of Artifex's official WebAssembly build).
//
// All coordinates are in PDF points (72 per inch) with the origin at the
// TOP-LEFT of the page, x growing right and y growing down, as delivered
// by MuPDF. A box is {x0, y0, x1, y1} with (x0, y0) the top-left corner.
import * as mupdf from "./vendor/mupdf/mupdf.js";

// in the browser, modules are imported at the ?v=<version> URL this one was
// loaded at (see worker.js), so a version bump reaches past the cache; under
// Node the query is empty
const V = new URL(import.meta.url).search;
const { VERSION } = await import(`./version.js${V}`);
const { default: CONFERENCES, conferenceId, profileFor } =
  await import(`./conferences/index.js${V}`);
export { VERSION, CONFERENCES, conferenceId, profileFor };
export const IN = 72.0; // PDF points per inch

// --- detection heuristics (how we recognize things, not what the CFP says) ---

const MIN_LINE_CHARS = 5;    // shorter lines (page/listing numbers) are stray marks
const HEADING_BUMP = 0.8;    // a heading is bold or this much larger than body text
const CULPRIT_SHARE = 0.25;  // more offending lines than this share of a page
                             // means the whole page overflows, not a few lines
const SYSTEMIC_PAGES = 3;    // an enlarged block overflows on more than this
const SYSTEMIC_FRAC = 0.5;   // many pages AND more than half of them: that is
                             // a systematic block enlargement (error); a few
                             // scattered overflows (a table, a URL) only warn
const MIN_WHOLE = 10;        // a page counts as over-full (error) only if at
                             // least this many lines overflow -- a high share
                             // on a sparse page (a wide table) does not
const BODY_TOL = 0.5;        // sizes within this of the dominant size are body text
const LEAD_MIN = 6;          // baseline gaps in this range sample the leading;
const LEAD_MAX = 20;         // anything else is a paragraph break
const MIN_GAPS = 8;          // don't judge a page's leading on fewer samples
const PROSE_MIN_FRAC = 0.33; // leading is sampled only below a line at least
                             // this fraction of the text-block width (prose,
                             // not narrow table/figure cells)
const APPENDIX_SPAN = 2;     // pages: the end-matter landmarks sit together
                             // (the CFP gives each appendix about a page)
const MIN_SQUEEZED = 2;      // one compressed heading may be a false positive
const COLUMN_SHARE = 0.6;    // lines that must sit in one half of the page
const MIN_COLUMN_LINES = 8;  // don't measure the column edges on fewer lines
const COLUMN_EDGE_TOL = 2.0; // how close a line must sit to a column edge to
                             // count as that column's text (see columnEdges)
const GUTTER_SHARE = 0.5;    // a page with more than this share of its lines
                             // reaching across the gutter is set in one column
const COLUMN_LINE_FRAC = 0.35; // a column's line fills this much of the block
                               // width (one-column pages: <= 4 such lines,
                               // two-column ones: 10 or more)
const PAGE_NUMBER_TOL = 12;  // how far off center a page number may sit (pt)
const OVERFULL_MAX = 3;      // overfull prose lines a page may have (see
                             // overfullTol)
const URL_SLACK = 0.6;        // a URL may end this far (em) past the edge: one
                             // typewriter character, whose box a "." or "/"
                             // barely inks
const LAST_LINE_TOL = 5;     // a baseline this close below the block's bottom
                             // edge (a subscript's) is the last line's (pt)
const ASCENT = 0.8;          // ink reaches this far above the baseline (em)
const DESCENT = 0.25;        // and this far below it
const FLOAT_GAP = 15;        // \textfloatsep sets floats off by more than this
const MERGE_GAP = 16;        // fragments this close share a visual row (the
                             // template's column gutter is ~21 pt)

const BOLD_RE = /bold|medi|heavy|black/i; // Nimbus bold = "-Medi"
// typewriter fonts, as \url and \texttt set them: Courier/Nimbus Mono
// ("NimbusMonL", "NimbusMonoPS"), Computer Modern (CMTT, cm-super SFTT),
// Latin Modern, and the like
const MONO_RE = /mono|monl|courier|cmtt|sftt|lmtt|txtt|typewriter|inconsolata/i;
// a word that names a URL: a scheme or "www." in any type, or a host or path
// set in typewriter type (where "and/or" is no URL)
const URL_SCHEME_RE = /^\W*([a-z][\w+.-]*:\/\/|www\.)/i;
const URL_PATH_RE = /[\w~-]\/[\w~.-]|\w\.[a-z]{2,}\//i;
// the CFP mandates these appendix titles verbatim ("this appendix must have
// exactly this title"), optionally numbered or lettered by \appendix
const REFS_RE = /^\s*(\d{1,2}|[A-Za-z])?[.\s]*(references|bibliography)\s*$/i;
const SECTION_RE = new RegExp(
  // a numbered heading is "N[.N] Word" whose word starts with a capital
  // (Title or Sentence case); the uppercase letter after the number keeps out
  // numbered pseudocode/algorithm lines ("8 end", "15 end"), and requiring
  // whitespace after the number keeps out list items ("1. End users ...":
  // the template numbers sections "7 Limitations", "2.1 Overview")
  "^(\\d{1,2}(\\.\\d{1,2})*\\s+[A-Z]|Abstract\\b|Acknowledg|Availability\\b|" +
  "References\\b|Bibliography\\b|Appendix\\b|Ethic|Open Science)");
// the leading number of a heading, whose dots give its depth ("2.1 Overview"
// -> \subsection). Numbering follows SECTION_RE's no-dot-after-the-number
// discipline, which is what keeps list items ("1. End users ...") out.
const HEADING_NUM_RE = /^\d{1,2}(\.\d{1,2})*(?=\s)/;
// a float caption's first line ("Figure 1: ...", "Table 2. ..."); the
// punctuation after the number is what keeps prose ("Table 2 shows") out
const CAPTION_RE = /^(figure|table|listing|algorithm)\s*\d{1,2}\s*[.:]/i;
const ABSTRACT_RE = /^Abstract\b/;
const ANON_RE = /anonym|blind|redact|omitt|under (review|submission)|(paper|submission)\s*(#|no\b|number|id)/i;
const AFFIL_RE = /universit|institut|college|laborator|department|school|academ|polytech|\.edu\b|\.ac\.|@/i;
// an e-mail address (also {a, b}@domain) or an ORCID iD (LNCS sets it in
// math: minus signs)
const CONTACT_RE = /[\w.+}-]+@[\w-]+\.[\w.-]+|\b(\d{4}[-−]){3}\d{3}[\dX]\b/;
// the authors naming a publication as their own: "our previous work", "our
// paper [3]", "In [12], we showed", "we previously proposed [5]"; "as we
// (previously) showed in Section 3" names no publication
const PUB = "(works?|papers?|stud(y|ies)|publications?|articles?)";
const CITE = "\\[[\\d,\\s–-]+\\]";
const SELF_CITE_RE = new RegExp(
  `\\b(our|my) (own )?(previous|prior|earlier|past|recent) ${PUB}\\b` +
  `|\\b(our|my) (own )?${PUB} ${CITE}` +
  `|\\bin ${CITE},? we (show|showed|shown|propose|proposed|present|presented|` +
  "introduced?|demonstrated?)\\b" +
  "|\\bwe (have )?previously (published|proposed|presented|showed|shown|" +
  `introduced|demonstrated) (in )?${CITE}`, "i");

// --- author-facing messages and levels -------------------------------------
// Everything an author can see -- each finding's rule id, its error/warning
// level, and its message -- in one reviewable place. `level` and `rule` are
// strings, or functions of the measured values where the outcome depends on
// how bad the measurement is (the thresholds themselves live in the profile).
// The checks below only measure and call report().

const MESSAGES = {
  "page-size": {
    rule: "page-size",
    level: "error",
    text: ({ n, w, h, r }) =>
      `${n} page(s) are ${(w / IN).toFixed(2)}" x ${(h / IN).toFixed(2)}", ` +
      "not " + r.papers.map(([name, pw, ph]) =>
        `${name} (${num(pw / IN)}" x ${num(ph / IN)}")`).join(" or "),
  },

  // a few isolated overflows (a wide table, a long code line or URL, a figure
  // bleeding out) are honest mistakes -> warning; overflow spread across many
  // pages is a systematic block enlargement -> error (systematic is set true).
  "text-block-lines": {
    rule: "text-block",
    level: ({ systematic }) => (systematic ? "error" : "warning"),
    text: ({ page, n, text, out, wide, tall, r }) =>
      `page ${page}: ${n} line(s) near "${text.slice(0, 40)}" fall ` +
      `${out.toFixed(out < 1 ? 1 : 0)} pt outside the ${blockStr(r)} ` +
      `text block (+${num(r.bearingTol)}-${num(r.overhangTol)} pt for ink); ` +
      (!tall ? "an over-wide table, listing, or figure?"
        : !wide ? "text above or below the block: a header/footer, or " +
                  "squeezed-in lines?"
        : "content outside the block"),
  },

  // most of the page's lines are outside the block: that page is over-full
  "text-block-page": {
    rule: "text-block",
    level: "error",
    text: ({ page, w, h, r }) =>
      `page ${page}: text spans ${(w / IN).toFixed(2)}" x ` +
      `${(h / IN).toFixed(2)}", exceeding the ${blockStr(r)} text block ` +
      `(+${num(r.bearingTol)}-${num(r.overhangTol)} pt for ink)`,
  },

  // a URL LaTeX could not break pushes its line past the edge: a slip that
  // fits no more text, kept apart from text-block so it never adds up to a
  // systematic enlargement
  "url-overflow": {
    rule: "url",
    level: "warning",
    text: ({ page, n, text, out, gutter }) =>
      `page ${page}: ${n === 1 ? "a URL runs" : `URLs on ${n} lines run`} ` +
      `up to ${out.toFixed(0)} pt ` +
      (gutter ? "past the left column, across the gutter over the right one "
              : "into the margin ") +
      `("${text.slice(0, 40)}"); LaTeX could not break ` +
      `${n === 1 ? "it" : "them"} -- \\usepackage{xurl} lets \\url break ` +
      "anywhere",
  },

  "text-block-graphics": {
    rule: "text-block",
    level: "warning",
    text: ({ page, w, h, r }) =>
      `page ${page}: content including graphics is ${(w / IN).toFixed(2)}" x ` +
      `${(h / IN).toFixed(2)}", exceeds the ${blockStr(r)} text block ` +
      `(+${num(r.graphicsTol / IN)}" tolerance)`,
  },

  "font-size": {
    rule: "font-size",
    level: ({ size, r }) => (size < r.fontErr ? "error" : "warning"),
    text: ({ size, r }) => (size < r.fontErr
      ? `dominant font size is ${num(size)} pt; the template sets body text ` +
        `at ${num(r.fontPt)} pt (measured as ~${num(r.fontRendered)} pt)`
      : `dominant font size is ${num(size)} pt, slightly below the expected ` +
        `~${num(r.fontRendered)} pt; please verify`),
  },

  "font-family": {
    rule: "font-family",
    level: "error",
    text: ({ font, r }) =>
      `dominant font '${font}' is not a recognized ${r.fontName} variant; ` +
      `the template sets body text in ${r.fontName}`,
  },

  // one per size-fixed role (see sizeRoles): text set smaller than the
  // template reclaims space, larger is a deviation but not a squeeze
  "size": {
    rule: ({ rule }) => rule,
    level: ({ got, want }) => (got < want ? "error" : "warning"),
    text: ({ what, got, want, n, pages }) =>
      `${what} on page(s) ${pageList(pages)} are set at ${num(got)} pt, not ` +
      `the ${num(want)} pt the template uses (${n} line(s))`,
  },

  "leading": {
    rule: "leading",
    level: ({ sample, r }) => (sample < r.leadingErr ? "error" : "warning"),
    text: ({ pages, sample, r }) =>
      `line spacing on page(s) ${pageList(pages)} is` +
      `${sample < r.leadingErr ? "" : " slightly"} below the ` +
      `${num(r.leadingPt)} pt the template sets (e.g. ${num(sample)} pt on ` +
      `page ${pages[0]}; \\linespread or savetrees-style hacks?)`,
  },

  "two-column": {
    rule: "two-column",
    level: "error",
    text: () =>
      "the layout does not look two-column; the template sets two columns",
  },

  "one-column": {
    rule: "one-column",
    level: "error",
    text: () =>
      "the layout looks two-column; the template sets a single column",
  },

  // same rule id: part of the paper set in two columns (e.g. with multicol)
  "one-column-pages": {
    rule: "one-column",
    level: "error",
    text: ({ pages }) =>
      `page(s) ${pageList(pages)} set text in two columns; the template sets ` +
      "a single column (shorter lines fit more text)",
  },

  // same rule id as two-column: the finding is that the layout is not in two
  // columns, seen per page rather than over the document
  "two-column-pages": {
    rule: "two-column",
    level: ({ pages, r }) => (pages.length > r.gutterPages ? "error" : "warning"),
    text: ({ pages, r }) =>
      `page(s) ${pageList(pages)} are not laid out in two columns: their text ` +
      "reaches across the gutter" +
      (pages.length > r.gutterPages
        ? "; the template sets two columns"
        : " -- a full-page float has no columns either, so please verify " +
          `(more than ${r.gutterPages} such page(s) is an error)`),
  },

  // page 1 has a fixed shape: the title block runs the full width, and under
  // it the body is in two columns from its first line to the last
  "two-column-page-1": {
    rule: "two-column",
    level: "error",
    text: ({ what }) =>
      `page 1: ${what} reaches across the gutter below the title block; the ` +
      "body starts in two columns there (a stretched-out abstract, or a " +
      "two-column float, which page 1 has no room for)",
  },

  "column-sep": {
    rule: "column-sep",
    level: "error",
    text: ({ gap, r }) =>
      `the gutter between the columns measures ${num(gap)} pt; the template ` +
      `sets \\columnsep to ${num(r.columnSep)} pt (a narrower gutter widens ` +
      "both columns and fits more text on every line)",
  },

  "heading-space": {
    rule: "heading-space",
    level: "error",
    text: ({ n, pages }) =>
      `${n} section headings on page(s) ${pageList(pages)} have compressed ` +
      "whitespace above them (titlesec/savetrees-style hacks?)",
  },

  "title-space": {
    rule: "title-space",
    level: ({ gap, r }) => (gap < r.titleGapErr ? "error" : "warning"),
    text: ({ gap, r }) =>
      `page 1: only ${gap.toFixed(1)} pt of whitespace below the title; the ` +
      `template leaves ~${num(r.titleGapPt)} pt (space-around-title trimming?)`,
  },

  // no warning band: the reserved title area is a fixed height, so a body
  // starting above it means that space was deliberately reclaimed
  "front-matter": {
    rule: "front-matter",
    level: "error",
    text: ({ top, r }) =>
      `page 1: the body starts only ${(top / IN).toFixed(2)}" from the top; the ` +
      `template's title block reserves ~${num(r.bodyStartPt / IN)}" ` +
      "(front matter squeezed with negative space or savetrees?)",
  },

  "anonymity": {
    rule: "anonymity",
    level: "error",
    text: ({ text, affil }) =>
      `the author block ("${text.slice(0, 40)}") does not look anonymized` +
      (affil ? " and appears to name an affiliation or e-mail address" : "") +
      "; submissions should be anonymized -- use e.g. 'Anonymous Submission'",
  },

  // camera-ready: the other way round, the authors must be named
  "authors": {
    rule: "authors",
    level: "error",
    text: ({ text, r }) =>
      (text ? `the author block ("${text.slice(0, 40)}") looks anonymized`
            : "page 1 has no author block") +
      `; ${r.isPoster ? "posters" : "final papers"} name the authors and ` +
      "their affiliations",
  },

  // contact details beside an otherwise anonymized author block
  "anonymity-contact": {
    rule: "anonymity",
    level: "warning",
    text: ({ text }) =>
      `page 1 shows an e-mail address or ORCID iD ("${text.slice(0, 40)}") ` +
      "above the abstract; submissions should be anonymized",
  },

  "anonymity-self-cite": {
    rule: "anonymity",
    level: "warning",
    text: ({ text, pages }) =>
      `page(s) ${pageList(pages)} cite the authors' own work ("${text}"); ` +
      "refer to your prior work in the third person",
  },

  "page-limit-unknown": {
    rule: "page-limit",
    level: "warning",
    text: ({ r }) =>
      "no References or appendix heading found; the " +
      `${r.pages.body}-page main-body limit could not be verified`,
  },

  "page-limit-no-refs": {
    rule: "page-limit",
    level: "warning",
    text: ({ text, page }) =>
      "no References heading found; the main body was taken to end at " +
      `"${text.slice(0, 30)}" on page ${page} -- is the bibliography missing?`,
  },

  "page-limit-short": {
    rule: "page-limit",
    level: "warning",
    text: ({ n, r }) =>
      `the main body has only ${n} page(s)` +
      (r.pages.body ? ` of the ${r.pages.body} allowed` : "") +
      `; is this the complete ${r.anonymous ? "submission" : "paper"}?`,
  },

  // the whole paper has a page limit (final papers, posters, some CFPs)
  "page-limit-total": {
    rule: "page-limit",
    level: "error",
    text: ({ n, r }) =>
      `the paper has ${n} pages; ` +
      `${r.isPoster ? "posters" : r.cameraReady ? "final papers" : "papers"} ` +
      `may have at most ${r.pages.total}, including the bibliography and ` +
      "appendices",
  },

  "page-limit-total-short": {
    rule: "page-limit",
    level: "warning",
    text: ({ n, r }) =>
      `the poster has only ${n} page(s); posters should have at least ` +
      `${r.pages.minTotal}, including the bibliography and appendices`,
  },

  "page-numbers": {
    rule: "page-numbers",
    level: "error",
    text: ({ pages }) =>
      `page(s) ${pageList(pages)} carry page numbers; final papers must ` +
      "suppress them (\\pagestyle{empty})",
  },

  "page-limit-exceeded": {
    rule: "page-limit",
    level: "error",
    text: ({ text, page, r }) =>
      `the main body must fit in ${r.pages.body} pages, but it runs onto ` +
      `page ${page}, where "${text.slice(0, 30)}" (its first end heading) begins`,
  },

  // the bibliography and the appendices each have their own page budget
  "page-limit-part": {
    rule: "page-limit",
    level: "error",
    text: ({ what, limit, from, to }) =>
      `pages ${from}-${to} hold the ${what}: more than the ${limit} page(s) ` +
      "the CFP allows",
  },

  "section-missing": {
    rule: ({ rule }) => rule,
    level: ({ required }) => (required ? "error" : "warning"),
    text: ({ title, required }) =>
      `no '${title}' section heading found; the CFP ` +
      `${required ? "requires" : "recommends"} it`,
  },

  "metadata-blinded": {
    rule: "metadata",
    level: "warning",
    text: ({ author }) =>
      `the PDF metadata still gives '${author}' as the author; final papers ` +
      "should name the authors there, or leave the field empty",
  },

  "metadata": {
    rule: "metadata",
    level: "error",
    text: ({ author }) =>
      `PDF metadata contains an author name ('${author}'); submissions should be ` +
      "anonymized",
  },

  "parse": {
    rule: "parse",
    level: "error",
    text: ({ verb, error }) =>
      `could not ${verb} PDF: ${error}; contact the chairs if you believe ` +
      "the file is valid",
  },
};

// Build the finding for MESSAGES[key] from the measured values.
function report(key, params = {}, loc = {}) {
  const spec = MESSAGES[key];
  const resolve = (v) => (typeof v === "function" ? v(params) : v);
  return finding(resolve(spec.level), resolve(spec.rule),
                 spec.text(params), loc);
}

// --- small helpers ------------------------------------------------------------

// Format a number for a message: 7 stays "7", 9.96 stays "9.96".
function num(v) {
  return String(Math.round(v * 1000) / 1000);
}

function blockStr(r) {
  return `${num(r.blockW / IN)}" x ${num(r.blockH / IN)}"`;
}

// Tally occurrences (a Counter): tally(map, key, count) then mode(map).
function tally(map, key, count = 1) {
  map.set(key, (map.get(key) || 0) + count);
}

function mode(map) {
  let best, bestCount = -1;
  for (const [key, count] of map) {
    if (count > bestCount) [best, bestCount] = [key, count];
  }
  return best;
}

function total(map) {
  let sum = 0;
  for (const count of map.values()) sum += count;
  return sum;
}

// Smallest box covering both `b` and `a` (which may be null).
function union(a, b) {
  if (!a) return { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
           x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

function asList(box) {
  return box ? [box.x0, box.y0, box.x1, box.y1] : null;
}

function pageList(pages) {
  return [...pages].sort((a, b) => a - b).join(", ");
}

// PDF text can decode to unpaired UTF-16 surrogates (a broken ToUnicode map).
// They are not characters, and JSON.stringify passes them through as \uD8xx
// escapes that strict readers (jq) reject -- one such paper would break a
// whole batch -- so drop the strays and keep the valid pairs.
function wellFormed(text) {
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g,
                      (m) => (m.length === 2 ? m : ""));
}

// --- geometry extraction ------------------------------------------------------
// A Line is {page, text, x0, y0, x1, y1, baseline, size, font, chars} where
// size and font are the dominant character size and font name on the line and
// chars counts its non-whitespace characters. A "solid" line has at least
// MIN_LINE_CHARS of them: stray marks (page numbers, listing-gutter digits)
// are not solid and do not define the text block.

function solid(line) {
  return line.chars >= MIN_LINE_CHARS;
}

// Walk one page's structured text. Returns the page's lines, the baseline
// gaps [gap, size above, size below] between consecutive lines of each
// block, and the page's character-size and font-name tallies.
function extractText(page, pageno) {
  const lines = [], gaps = [], sizes = new Map(), fonts = new Map();
  let cur = null, prev = null;

  const finishLine = () => {
    if (!cur || total(cur.sizes) === 0) { cur = null; return; }
    // a listing's line number, set smaller in the margin, is no part of the
    // line: measure from the first glyph after it
    const size = mode(cur.sizes), lefts = cur.lefts;
    const n = lefts.findIndex(([c, , sz]) =>
      !/\d/.test(c) || sz >= size - BODY_TOL);
    const x0 = n > 0 ? Math.min(...lefts.slice(n).map(([, x]) => x)) : cur.x0;
    const line = {
      page: pageno, text: wellFormed(cur.text.trim()),
      x0, y0: cur.y0, x1: cur.x1, y1: cur.y1,
      baseline: mode(cur.baselines),
      size, font: mode(cur.fonts),
      nfonts: cur.fonts.size,  // 1 = uniformly styled row (see isHeading)
      chars: cur.text.replace(/\s/g, "").length,
      words: cur.words,        // [{text, x1, mono}], left to right
    };
    for (const [size, count] of cur.sizes) tally(sizes, size, count);
    for (const [font, count] of cur.fonts) tally(fonts, font, count);
    if (prev && line.baseline - prev.baseline >= LEAD_MIN
             && line.baseline - prev.baseline <= LEAD_MAX) {
      // 4th field: width of the line above, so leading can be sampled from
      // prose lines only and not from narrow table/figure cells (bodyGaps)
      gaps.push([Math.round((line.baseline - prev.baseline) * 10) / 10,
                 prev.size, line.size, prev.x1 - prev.x0]);
    }
    lines.push(line);
    prev = line;
    cur = null;
  };

  const stext = page.toStructuredText();
  stext.walk({
    beginTextBlock() { prev = null; },     // gaps are measured within a block
    beginLine() { cur = { text: "", x0: Infinity, y0: Infinity, x1: -Infinity,
                          y1: -Infinity, sizes: new Map(), fonts: new Map(),
                          baselines: new Map(), lefts: [], words: [],
                          word: null }; },
    onChar(char, origin, font, size, quad) {
      const fontName = cur && char.trim() !== "" ? font.getName() : null;
      font.destroy();
      if (!cur) return;
      cur.text += char;
      if (char.trim() === "") {            // whitespace has no geometry to keep
        cur.word = null;
        return;
      }
      tally(cur.sizes, Math.round(size * 10) / 10);
      tally(cur.fonts, fontName);
      tally(cur.baselines, Math.round(origin[1] * 10) / 10);
      const [ulx, uly, urx, ury, llx, lly, lrx, lry] = quad;
      cur.lefts.push([char, Math.min(ulx, llx), size]);
      // the quad spans the font's declared ascent and descent, which some
      // fonts (OpenType, as LuaLaTeX embeds them) overstate: cap it per em
      cur.x0 = Math.min(cur.x0, ulx, llx);
      cur.y0 = Math.min(cur.y0, Math.max(uly, ury, origin[1] - ASCENT * size));
      cur.x1 = Math.max(cur.x1, urx, lrx);
      cur.y1 = Math.max(cur.y1, Math.min(lly, lry, origin[1] + DESCENT * size));
      // a word is typewriter if its first glyph is (a URL's trailing comma
      // is not)
      if (!cur.word) {
        cur.word = { text: "", x1: -Infinity,
                     mono: MONO_RE.test(fontName) };
        cur.words.push(cur.word);
      }
      cur.word.text += char;
      cur.word.x1 = Math.max(cur.word.x1, urx, lrx);
    },
    endLine: finishLine,
    endTextBlock: finishLine,
  });
  stext.destroy();
  return { lines, gaps, sizes, fonts };
}

// MuPDF splits a visual row into separate lines at large horizontal gaps
// (e.g. a section heading arrives as "1" plus "Introduction"). Rejoin
// fragments in the same font and size that share a baseline and sit within
// MERGE_GAP of each other, so lines read the way authors see them. The
// column gutter stays unmerged, even when narrowed below MERGE_GAP, and so do
// unrelated neighbors like a code listing's tiny gutter numbers next to
// the code itself (different font size).
function mergeRows(lines, width) {
  const sorted = [...lines].sort((a, b) => (a.baseline - b.baseline) || (a.x0 - b.x0));
  const merged = [];
  for (const line of sorted) {
    const last = merged[merged.length - 1];
    const gap = last ? line.x0 - last.x1 : Infinity;
    if (last && Math.abs(line.baseline - last.baseline) < 0.6
             && gap > -2 && gap < MERGE_GAP
             && !(last.x1 < width / 2 && line.x0 > width / 2)  // the gutter
             && Math.abs(line.size - last.size) <= 0.3 && line.font === last.font) {
      last.text += " " + line.text;
      last.words = last.words.concat(line.words);
      if (line.chars > last.chars) { // the longer fragment sets size and font
        last.size = line.size;
        last.font = line.font;
      }
      last.nfonts = Math.max(last.nfonts, line.nfonts);
      last.chars += line.chars;
      last.x1 = Math.max(last.x1, line.x1);
      last.y0 = Math.min(last.y0, line.y0);
      last.y1 = Math.max(last.y1, line.y1);
    } else {
      merged.push({ ...line });
    }
  }
  return merged;
}

// Collect the bounding box of every drawing and image on the page by
// replaying its content stream into a device that only records geometry.
function extractGraphics(page, width, height) {
  const gfx = [];
  // Active clip rectangles, innermost last. Plot data often extends past
  // its axes and is clipped away in the PDF: without intersecting against
  // the clip, such invisible content inflates a figure's bounds (seen in
  // the wild reaching y=0). Only recorded bounds are clipped; the stack
  // must stay balanced, so unknown clip shapes push a non-narrowing entry.
  const clips = [];
  const clip = () => (clips.length ? clips[clips.length - 1] : null);
  const pushClip = (rect) => {
    const c = clip();
    clips.push(c ? [Math.max(rect[0], c[0]), Math.max(rect[1], c[1]),
                    Math.min(rect[2], c[2]), Math.min(rect[3], c[3])] : rect);
  };
  const record = (rect) => {
    const c = clip() || [0, 0, width, height];
    const box = { x0: Math.max(rect[0], c[0], 0),
                  y0: Math.max(rect[1], c[1], 0),
                  x1: Math.min(rect[2], c[2], width),
                  y1: Math.min(rect[3], c[3], height) };
    if (box.x1 > box.x0 && box.y1 > box.y0) gfx.push(box);
  };
  const pathRect = (path, stroke, ctm) =>
    mupdf.Rect.transform(path.getBounds(stroke, mupdf.Matrix.identity), ctm);
  const unitRect = (ctm) => {            // the unit square under `ctm`
    const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
    const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const drop = (...objs) => { for (const o of objs) o.destroy(); };
  const device = new mupdf.Device({
    fillPath(path, evenOdd, ctm, cs) { record(pathRect(path, null, ctm)); drop(path, cs); },
    strokePath(path, stroke, ctm, cs) { record(pathRect(path, stroke, ctm)); drop(path, stroke, cs); },
    fillImage(image, ctm) { record(unitRect(ctm)); drop(image); },
    fillImageMask(image, ctm, cs) { record(unitRect(ctm)); drop(image, cs); },
    fillShade(shade, ctm) { record(unitRect(ctm)); },
    clipPath(path, evenOdd, ctm) { pushClip(pathRect(path, null, ctm)); drop(path); },
    clipStrokePath(path, stroke, ctm) { pushClip(pathRect(path, stroke, ctm)); drop(path, stroke); },
    clipImageMask(image, ctm) { pushClip(unitRect(ctm)); drop(image); },
    clipText(text) { pushClip(clip() || [0, 0, width, height]); drop(text); },
    clipStrokeText(text, stroke) { pushClip(clip() || [0, 0, width, height]); drop(text, stroke); },
    popClip() { clips.pop(); },
  });
  page.run(device, mupdf.Matrix.identity);
  device.close();
  device.destroy();
  return gfx;
}

// The text lines that count on a page (see `solid`).
function solidLines(page) {
  return page.lines.filter(solid);
}

// Union of a page's solid text lines; null if there are none.
function textBBox(page) {
  return solidLines(page).reduce((box, l) => union(box, l), null);
}

// All content on a page, graphics included; null on a blank page.
function contentBBox(page) {
  return page.gfx.reduce((box, g) => union(box, g), textBBox(page));
}

// Analyze an opened MuPDF document into the plain facts the checks need:
//   { pages: [{number, width, height, lines, gaps, gfx}],
//     bodySize, bodyFont, author, window }
// Throws if the file has no extractable text.
export function analyze(doc, rules) {
  const sizes = new Map(), fonts = new Map();
  const pages = [];
  // a running head: the small line the template sets just above the block
  // (a table caption pulled up into the margin is just as small, but no head)
  const head = (l) => rules.headZone && l.y1 <= rules.blockY0
    && l.y0 >= rules.blockY0 - rules.headZone && l.size <= rules.headPt
    && !CAPTION_RE.test(l.text);
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i);
    const [x0, y0, x1, y1] = page.getBounds();
    const width = x1 - x0, height = y1 - y0;
    const text = extractText(page, i + 1);
    for (const [size, count] of text.sizes) tally(sizes, size, count);
    for (const [font, count] of text.fonts) tally(fonts, font, count);
    pages.push({ number: i + 1, width, height,
                 lines: mergeRows(text.lines, width).filter((l) => !head(l)),
                 gaps: text.gaps,
                 sizes: text.sizes, fonts: text.fonts,
                 gfx: extractGraphics(page, width, height) });
    page.destroy();
  }
  if (sizes.size === 0) {
    throw new Error("no text found (scanned or image-only file?)");
  }
  // The template's block plus the ink tolerance, the same for every paper: a
  // window fitted to the paper would slide along with a displaced block.
  const span = (lo, length) => ({ lo: lo - rules.bearingTol,
                                  hi: lo + length + rules.overhangTol });
  const window = { x: span(rules.blockX0, rules.blockW),
                   y: span(rules.blockY0, rules.blockH) };
  const result = { pages, bodySize: mode(sizes), bodyFont: mode(fonts),
                   author: wellFormed(doc.getMetaData("info:Author") || ""),
                   window,
                   bodyEnd: null,                  // first refs/appendix heading
                   bodyEndPage: pages.length + 1 };
  // Font and leading rules apply to the MAIN BODY: a long bibliography,
  // appendix listings, or tables may legitimately use denser text and must
  // not skew the dominant size. Locate the end of the body (found with the
  // document-wide guess) and re-derive the dominant size and font from the
  // body pages only.
  result.endMatter = endMatter(result, rules);
  result.bodyEnd = result.endMatter[0] || null;
  if (result.bodyEnd) {
    result.bodyEndPage = result.bodyEnd.page;
    if (result.bodyEndPage > 1) {
      const bodySizes = new Map(), bodyFonts = new Map();
      for (const p of pages.slice(0, result.bodyEndPage - 1)) {
        for (const [size, count] of p.sizes) tally(bodySizes, size, count);
        for (const [font, count] of p.fonts) tally(bodyFonts, font, count);
      }
      if (bodySizes.size) {
        result.bodySize = mode(bodySizes);
        result.bodyFont = mode(bodyFonts);
      }
    }
  }
  result.parts = endParts(result, rules);
  return result;
}

// (page, gap) between consecutive body-text baselines, on body pages only.
// Gaps next to footnote- or table-sized text are excluded, and pages after
// the one where the bibliography/appendices start are free (see analyze;
// the marker page itself still holds body text above the heading), so
// legitimately denser text cannot skew the line-spacing measurement --
// except appendices with a page budget of their own (see endParts).
function bodyGaps(doc) {
  const result = [];
  const proseWidth = PROSE_MIN_FRAC * (doc.window.x.hi - doc.window.x.lo);
  const appendix = doc.parts.find((part) =>
    part.what === "appendices" && part.limit);
  for (const p of doc.pages) {
    if (p.number > doc.bodyEndPage && !(appendix
        && p.number >= appendix.start.page && p.number <= appendix.end)) continue;
    for (const [gap, above, below, wAbove] of p.gaps) {
      if (Math.abs(above - doc.bodySize) <= BODY_TOL
          && Math.abs(below - doc.bodySize) <= BODY_TOL
          && wAbove >= proseWidth) {  // skip narrow table/figure cells
        result.push([p.number, gap]);
      }
    }
  }
  return result;
}

// Never smaller than body text (rules out bold keywords in 8 pt listings).
function isHeading(doc, line) {
  return line.size >= doc.bodySize + HEADING_BUMP
      || (line.size >= doc.bodySize - BODY_TOL && BOLD_RE.test(line.font));
}

// The fragments sitting to the right of `line`, on its own baseline.
function beside(page, line) {
  return page.lines.filter((n) => n !== line && n.x0 >= line.x1 - 2
                                && Math.abs(n.baseline - line.baseline) < 2);
}

// Numbered-heading depth (1 = \section, 2 = \subsection, ...), 0 if the line
// is not a numbered heading.
function headingDepth(doc, line) {
  const number = line.nfonts === 1 && isHeading(doc, line)
                 && SECTION_RE.test(line.text) && HEADING_NUM_RE.exec(line.text);
  return number ? number[0].split(".").length : 0;
}

// Heading lines in reading order: per page, left column then right, top down.
function* headings(doc) {
  for (const p of doc.pages) {
    const column = (l) => (l.x0 > p.width / 2 ? 1 : 0);
    yield* p.lines.filter((l) => isHeading(doc, l))
                  .sort((a, b) => column(a) - column(b) || a.y0 - b.y0);
  }
}

// Where the end matter (the appendices and References) begins: the page
// limit does not count it. A landmark counts at its LAST occurrence, since
// ethics may be discussed in the body, or named in the title, long before
// the appendix; and one standing far ahead of the next is such a mention
// rather than the start of the appendices.
function endMatter(doc, rules) {
  const heads = [...headings(doc)];
  const landmarks = lastLandmarks(doc, heads, rules);
  const start = landmarks.find((l, i) => {
    const next = landmarks[i + 1];
    // References is never a body mention, nor is the first lettered appendix;
    // another appendix landmark is one unless the next landmark follows
    // closely (a bibliography can run for pages)
    return !next || REFS_RE.test(l.text) || l === appendixStart(doc, heads, rules)
      || next.page - l.page <= APPENDIX_SPAN;
  });
  return start ? heads.slice(heads.indexOf(start)) : [];
}

// The last heading matching each end-matter pattern, in reading order. The
// CFP's verbatim title wins where a paper uses it, then a title-sized
// heading: the template's own appendix boilerplate ("... study the Ethics
// Guidelines ...") is bold body text and matches the loose pattern too.
function lastLandmarks(doc, heads, rules) {
  const ends = [{ match: REFS_RE }, ...sections(rules)];
  return ends
    .map(({ match, title }) => {
      // the paper's title is no section, whatever it names
      const hits = heads.filter((l) => match.test(l.text) && l.size < rules.titlePt[0]);
      const exact = hits.filter((l) => title && numbered(l.text) === title.toLowerCase());
      const titled = hits.filter((l) => l.size >= doc.bodySize + HEADING_BUMP);
      return [exact, titled, hits].find((set) => set.length)?.pop();
    })
    .concat(appendixStart(doc, heads, rules))
    .filter(Boolean)
    .sort((a, b) => heads.indexOf(a) - heads.indexOf(b));
}

// The first section-sized heading in the template's appendix style ("A
// Proofs", "Appendix") that no numbered body section follows: an unnumbered
// body section can look the same ("A Note on Terminology").
function appendixStart(doc, heads, rules) {
  return rules.appendixRe && heads.find((l, i) => rules.appendixRe.test(l.text)
    && l.size >= doc.bodySize + HEADING_BUMP && l.size < rules.titlePt[0]
    && !heads.slice(i + 1).some((n) => headingDepth(doc, n)));
}

// The CFP's sections, each with its pattern: the title's own by default.
function sections(rules) {
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return rules.sections.map((s) =>
    ({ ...s, match: s.match || new RegExp(escape(s.title), "i") }));
}

// A heading's text without its number, in lower case ("7 Open Science").
function numbered(text) {
  return text.replace(/^(\d{1,2}[.\s]*|[A-Z][.\s]+)?/, "").trim().toLowerCase();
}

// The parts after the body, in page order: [{start, what, limit, end,
// next}], where `limit` is the part's own page budget, if any, and `end` its
// last page -- the page the next part starts on if this one's text runs
// onto it.
function endParts(doc, rules) {
  const heads = [...headings(doc)];
  const parts = [[doc.endMatter.find((l) => REFS_RE.test(l.text)),
                  "bibliography", rules.pages.references],
                 [appendixStart(doc, heads, rules), "appendices",
                  rules.pages.appendices]]
    .filter(([start]) => start && doc.endMatter.includes(start))
    .sort(([a], [b]) => heads.indexOf(a) - heads.indexOf(b));
  const last = Math.max(...doc.pages.filter((p) => solidLines(p).length)
                                    .map((p) => p.number));
  return parts.map(([start, what, limit], i) => {
    const next = parts[i + 1]?.[0];
    const end = !next ? last
      : bodyPrecedes(doc, next, true) ? next.page : next.page - 1;
    return { start, what, limit, end, next };
  });
}

// --- the checks: each takes (doc, rules) and returns a list of findings ------
// -----------------------------------------------------------------------------

export function finding(level, rule, message,
                        { page = null, bbox = null, pages = null,
                          boxes = null } = {}) {
  return { level, rule, message, page, bbox,
           pages: pages ? [...pages].sort((a, b) => a - b) : null,
           boxes }; // multi-page highlights: [[page, [x0, y0, x1, y1]], ...]
}

// Pages must have one of the allowed paper sizes.
function checkPageSize(doc, r) {
  const fits = (p) => r.papers.some(([, w, h]) =>
    Math.abs(p.width - w) <= r.pageTol && Math.abs(p.height - h) <= r.pageTol);
  const bad = doc.pages.filter((p) => !fits(p));
  if (!bad.length) return [];
  return [report("page-size",
    { n: bad.length, w: bad[0].width, h: bad[0].height, r },
    { page: bad[0].number })];
}

// The word with which `line` runs past `edge`, if that word is (part of) a
// URL. LaTeX breaks \url only at its slashes and dots, and \texttt not at
// all, so one long URL overruns the line it ends up on: an honest slip that
// gains no room. A URL that \url broke at the end of the line above carries
// on here as a typewriter word with neither scheme nor slash.
function urlOverrun(page, line, edge) {
  const words = line.words || [];
  const word = words.find((w) => w.x1 > edge);
  if (!word) return null;
  const url = (w) => URL_SCHEME_RE.test(w.text)
                     || (w.mono && URL_PATH_RE.test(w.text));
  if (url(word)) return word;
  if (!word.mono || word !== words[0]) return null;
  const above = page.lines.find((a) => a.baseline < line.baseline
    && line.baseline - a.baseline < 1.5 * line.size
    && a.x0 < line.x1 && a.x1 > line.x0);
  const last = above?.words?.at(-1);
  return last && last.mono && url(last) ? word : null;
}

// Lines that overrun the right margin only by a URL, or in two columns run
// across the gutter into the right column, where they print over its text (a
// few points into the gutter show no more than they do in the margin, and the
// template's own bibliography has one): [{line, word, out, gutter}], with
// `out` measured from the block's or the left column's edge.
function urlOverruns(doc, p, r, edges) {
  const { x, y } = doc.window;
  const found = [];
  for (const l of solidLines(p)) {
    if (l.x0 < x.lo || l.y0 < y.lo || l.y1 > y.hi) continue;
    let word = l.x1 > x.hi && urlOverrun(p, l, x.hi);
    if (word) {
      found.push({ line: l, word, out: l.x1 - (r.blockX0 + r.blockW),
                   gutter: false });
      continue;
    }
    if (!edges || l.x0 > p.width / 2) continue;
    word = l.x1 > edges.start && urlOverrun(p, l, edges.start);
    if (word) found.push({ line: l, word, out: l.x1 - edges.end, gutter: true });
  }
  return found;
}

// Text must fit the block window placed once per document. A few isolated
// overflows (a wide table, a long code line, a bleeding figure) are honest
// mistakes and warn; overflow on many pages is a systematic block enlargement
// and errors, as does a page whose text is mostly outside the block.
function checkTextBlock(doc, r) {
  const { x, y } = doc.window;
  // classify each page's overflow first, so the level can reflect how
  // widespread it is across the document
  const pages = [];
  for (const p of doc.pages) {
    // a line only a URL pushes past the right edge is no enlarged block:
    // checkUrls reports it on its own
    const urls = new Set(urlOverruns(doc, p, r, null).map((u) => u.line));
    // final papers may carry the publisher's notice (copyright, DOI) in
    // small print below page 1's block
    const notice = (l) => r.notice && p.number === 1
      && l.y0 >= r.blockY0 + r.blockH && l.size < doc.bodySize - BODY_TOL;
    const pl = solidLines(p).filter((l) => !urls.has(l) && !notice(l));
    let wide = pl.filter((l) => l.x0 < x.lo || l.x1 > x.hi);
    // a few prose lines a word or list label past the edge: overfull \hboxes
    if (wide.length <= OVERFULL_MAX && wide.every((l) =>
        Math.max(x.lo - l.x0, l.x1 - x.hi) <= r.overfullTol
        && Math.abs(l.size - doc.bodySize) <= BODY_TOL)) wide = [];
    // a column's last baseline sits on the bottom edge: what hangs below it
    // (descenders, subscripts, sum limits) is part of that line
    const tall = pl.filter((l) => l.y0 < y.lo || (l.y1 > y.hi
      && l.baseline > r.blockY0 + r.blockH + LAST_LINE_TOL));
    const culprits = wide.concat(tall.filter((l) => !wide.includes(l)));
    const out = culprits.length ? Math.max(...culprits.flatMap((l) =>
      [x.lo - l.x0, l.x1 - x.hi, y.lo - l.y0, l.y1 - y.hi])) : 0;
    const whole = culprits.length >= MIN_WHOLE
                  && culprits.length > pl.length * CULPRIT_SHARE;
    pages.push({ p, pl, wide, tall, culprits, out, whole });
  }
  // systematic: a page over-full end to end, or text spilling on many pages
  // AND on more than half the document (an enlarged block, not scattered
  // isolated overflows like a wide table or an unbreakable URL here and there)
  const overflowPages = pages.filter((i) => i.culprits.length).length;
  const systematic = pages.some((i) => i.whole)
    || (overflowPages > SYSTEMIC_PAGES
        && overflowPages > SYSTEMIC_FRAC * doc.pages.length);

  const findings = [];
  for (const i of pages) {
    if (i.culprits.length && i.whole) {
      const box = textBBox(i.p);
      findings.push(report("text-block-page",
        { page: i.p.number, w: box.x1 - box.x0, h: box.y1 - box.y0, r },
        { page: i.p.number, bbox: asList(box) }));
    } else if (i.culprits.length) {
      const box = i.culprits.reduce((b, l) => union(b, l), null);
      findings.push(report("text-block-lines",
        { page: i.p.number, n: i.culprits.length, text: i.culprits[0].text,
          out: i.out, wide: i.wide.length, tall: i.tall.length, systematic, r },
        { page: i.p.number, bbox: asList(box) }));
    } else {
      // final papers may carry badges in page 1's top margin
      const gfx = i.p.gfx.filter((g) =>
        !(r.badges && i.p.number === 1 && g.y1 <= r.blockY0));
      const box = gfx.reduce((b, g) => union(b, g),
                             i.pl.reduce((b, l) => union(b, l), null));
      if (!box) continue;
      const w = box.x1 - box.x0, h = box.y1 - box.y0;
      if (w > r.blockW + r.graphicsTol || h > r.blockH + r.graphicsTol) {
        findings.push(report("text-block-graphics",
          { page: i.p.number, w, h, r }, { page: i.p.number, bbox: asList(box) }));
      }
    }
  }
  return findings;
}

// URLs too long for their line: LaTeX lets them run into the margin (or, in
// two columns, the gutter). One per page is reported, as a warning however
// many pages have one: an overrunning URL is a slip, and fits no more text.
function checkUrls(doc, r) {
  const edges = r.columns === 2 ? columnEdges(doc) : null;
  const findings = [];
  for (const p of doc.pages) {
    const urls = urlOverruns(doc, p, r,
                             edges?.n >= MIN_COLUMN_LINES ? edges : null)
      .filter((u) => u.gutter
                     || u.out > r.overhangTol + URL_SLACK * u.line.size);
    if (!urls.length) continue;
    const worst = urls.reduce((a, b) => (b.out > a.out ? b : a));
    findings.push(report("url-overflow",
      { page: p.number, n: urls.length, text: worst.word.text, out: worst.out,
        gutter: worst.gutter },
      { page: p.number,
        bbox: asList(urls.reduce((b, u) => union(b, u.line), null)) }));
  }
  return findings;
}

// Body text must be 10 pt, in the template's font family if it fixes one.
function checkFont(doc, r) {
  const findings = [];
  if (doc.bodySize < r.fontWarn) {
    findings.push(report("font-size", { size: doc.bodySize, r }));
  }
  if (r.fontRe && !r.fontRe.test(doc.bodyFont)) {
    findings.push(report("font-family", { font: doc.bodyFont, r }));
  }
  return findings;
}

// A run-in \paragraph label: a bold lead-in with BODY-SIZE paragraph text
// carrying on right beside it. Demanding body-size prose next to the label is
// what tells a shrunken label -- the abuse makes the label small and leaves
// the prose alone -- from a bold cell in a small-print table, and demanding
// it right beside the label keeps out the next column of a centered heading.
// Prose has lowercase words: a figure's digits or a heading's small caps
// beside bold text make no label.
function paragraphLabel(doc, page, line) {
  return line.nfonts === 1 && BOLD_RE.test(line.font)
    && beside(page, line).some((n) => n.x0 < line.x1 + MERGE_GAP
      && Math.abs(n.size - doc.bodySize) <= BODY_TOL
      && /\p{Ll}{2}/u.test(n.text));
}

// The abstract: the page-1 prose under its heading, down to the first
// numbered heading. Only the left half of the page counts -- the right-hand
// column at that height is already section 1 -- which still covers an
// abstract stretched across both columns, as it starts at the block's left
// edge.
function abstractLines(doc) {
  const p1 = doc.pages[0];
  const head = p1.lines.find((l) => ABSTRACT_RE.test(l.text));
  if (!head) return [];
  const under = (l) => l.y0 > head.y1 && l.x0 < p1.width / 2;
  const end = Math.min(Infinity, ...p1.lines
    .filter((l) => under(l) && headingDepth(doc, l)).map((l) => l.y0));
  return p1.lines.filter((l) => solid(l) && under(l) && l.y1 < end);
}

// The lines playing each role whose size the template fixes, as
// [rule id, what the author sees, expected pt, lines, larger is fine?]. Body
// pages only: the end matter may legitimately run denser (see analyze).
// Captions and bibliographies set larger take more room, not less, so only
// shrinking them counts.
function* sizeRoles(doc, r) {
  const body = doc.pages.filter((p) => p.number <= doc.bodyEndPage);
  const lines = body.flatMap((p) => p.lines.filter(solid));
  yield ["abstract-size", "abstract lines", r.abstractPt, abstractLines(doc)];
  yield ["caption-size", "float captions", r.captionPt,
         lines.filter((l) => CAPTION_RE.test(l.text)), true];
  yield ["paragraph-size", "run-in \\paragraph labels", r.paragraphPt,
         body.flatMap((p) => p.lines.filter((l) => paragraphLabel(doc, p, l)))];
  for (const [i, want] of r.headingPt.entries()) {
    yield ["heading-size", `\\${"sub".repeat(i)}section headings`, want,
           lines.filter((l) => headingDepth(doc, l) === i + 1)];
  }
  const refs = doc.parts.find((part) => part.what === "bibliography");
  if (r.refsPt && refs) {
    yield ["refs-size", "bibliography entries", r.refsPt, partLines(doc, refs),
           true];
  }
}

// The text lines of a part, between its heading and the next part's.
function partLines(doc, { start, end, next }) {
  return doc.pages.slice(start.page - 1, end).flatMap((p) => p.lines.filter((l) =>
    solid(l) && (p.number > start.page || l.y0 > start.y1)
    && (!next || p.number < next.page || l.y1 <= next.y0)));
}

// The template fixes the size of the abstract, of float captions, of run-in
// \paragraph labels and of every heading level; setting any of them smaller
// reclaims space the 10 pt format reserves (larger is a deviation too, but
// not a squeeze, and not flagged at all for captions and references). Each
// role is judged by its DOMINANT size, the way body text is (see checkFont):
// one \titleformat or \small explains every line it touches, and a stray
// inline formula cannot trip the rule.
function checkSizes(doc, r) {
  const findings = [];
  for (const [rule, what, want, lines, largerOk] of sizeRoles(doc, r)) {
    if (want === null) continue;        // a size the template leaves open
    const sizes = new Map();
    for (const l of lines) tally(sizes, l.size);
    const got = mode(sizes);
    if (got === undefined || Math.abs(got - want) <= r.sizeTol) continue;
    if (largerOk && got > want) continue;
    const off = lines.filter((l) => Math.abs(l.size - want) > r.sizeTol);
    findings.push(report("size",
      { rule, what, got, want, n: off.length,
        pages: new Set(off.map((l) => l.page)) },
      { page: off[0].page, boxes: off.map((l) => [l.page, asList(l)]) }));
  }
  return findings;
}

// Baselines must be 12 pt apart, checked per page so locally applied
// squeezing (e.g. savetrees' \linespread) cannot hide behind the average.
function checkLeading(doc, r) {
  const byPage = new Map();
  for (const [page, gap] of bodyGaps(doc)) {
    if (!byPage.has(page)) byPage.set(page, new Map());
    tally(byPage.get(page), gap);
  }
  const modes = new Map();
  for (const [page, counts] of byPage) {
    if (total(counts) >= MIN_GAPS) modes.set(page, mode(counts));
  }
  for (const limit of [r.leadingErr, r.leadingWarn]) {
    const bad = [...modes.keys()].filter((pg) => modes.get(pg) < limit)
      .sort((a, b) => a - b);
    if (bad.length) {
      return [report("leading", { pages: bad, sample: modes.get(bad[0]), r },
                     { page: bad[0], pages: bad })];
    }
  }
  return [];
}

// In two columns, most lines lie entirely in one half of the page; in one,
// most do not (heuristic).
function checkTwoColumn(doc, r) {
  const body = doc.pages.slice(0, r.pages.body ?? doc.pages.length)
    .flatMap((p) => p.lines);
  const mid = doc.pages[0].width / 2;
  const split = body.filter((l) => l.x1 < mid || l.x0 > mid).length;
  if (!body.length) return [];
  if (r.columns === 2 && split / body.length < COLUMN_SHARE) {
    return [report("two-column")];
  }
  if (r.columns === 1 && split / body.length >= COLUMN_SHARE) {
    return [report("one-column")];
  }
  return r.columns === 1 ? checkColumnPages(doc, r) : [];
}

// One-column pages with a stretch set in two columns: many lines of body-size
// prose that each fill most of one half of the block. In one column only a
// paragraph's short last line sits in one half like that.
function checkColumnPages(doc, r) {
  const pages = doc.pages.filter((p) => {
    const mid = p.width / 2;
    return p.number <= doc.bodyEndPage && solidLines(p).filter((l) =>
      Math.abs(l.size - doc.bodySize) <= BODY_TOL && (l.x1 < mid || l.x0 > mid)
      && l.x1 - l.x0 >= COLUMN_LINE_FRAC * r.blockW).length >= MIN_COLUMN_LINES;
  }).map((p) => p.number);
  return pages.length
    ? [report("one-column-pages", { pages }, { page: pages[0], pages })]
    : [];
}

// Page 1 is laid out to a fixed shape: the title block runs the full width of
// the text block, and below it -- from the abstract on -- the body is in two
// columns all the way down. So nothing under the title block may reach across
// the gutter: not text (an abstract stretched over both columns reclaims the
// whole second column of the front matter), and not a graphic (page 1 has no
// room for a two-column float, which is why LaTeX defers one placed there).
function checkPageOne(doc, edges) {
  const p1 = doc.pages[0];
  const head = p1.lines.find((l) => ABSTRACT_RE.test(l.text));
  if (!head) return [];         // nothing delimits the title block
  const spans = (x0, x1) => x0 < edges.end - COLUMN_EDGE_TOL
                         && x1 > edges.start + COLUMN_EDGE_TOL;
  // (a URL overrunning the left column is no stretched text: checkUrls)
  const line = p1.lines.filter((l) => solid(l) && l.y0 >= head.y0
                                   && spans(l.x0, l.x1)
                                   && !urlOverrun(p1, l, edges.end + COLUMN_EDGE_TOL))
                       .sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))[0];
  const gfx = p1.gfx.find((g) => g.y0 >= head.y0 && spans(g.x0, g.x1));
  if (!line && !gfx) return [];
  const what = line ? `text ("${line.text.slice(0, 40)}")` : "a graphic";
  return [report("two-column-page-1", { what },
                 { page: 1, bbox: asList(line || gfx) })];
}

// Two things about the gutter between the columns, from the one measurement
// of where the columns are (columnEdges):
//
//   column-sep  -- it must not be narrowed. The space taken from it widens
//                  both columns and fits more text on every line, while the
//                  text block as a whole stays the size it should be.
//   two-column  -- page 1 must keep it clear below the title block, and the
//                  body pages must keep it clear. A page whose lines
//                  mostly reach across it is set in one column. A full-page
//                  float is laid out that way too, so a few such pages only
//                  warn; more than that is the obvious mistake of submitting
//                  a paper in one column.
function checkColumnSep(doc, r) {
  if (r.columns !== 2 || checkTwoColumn(doc, r).length) return [];
  const edges = columnEdges(doc);
  if (edges.n < MIN_COLUMN_LINES) return [];
  const findings = [];
  const gap = Math.round((edges.start - edges.end) * 10) / 10;
  // for the web UI: the measured gutter next to the template's, both anchored
  // at the left column's edge and as tall as the block
  const y0 = r.blockY0, y1 = r.blockY0 + r.blockH;
  doc.gutter = { pt: gap,
                 measured: [edges.end, y0, edges.start, y1],
                 allowed: [edges.end, y0, edges.end + r.columnSep, y1] };
  if (gap < r.columnSep - r.columnSepTol) {
    findings.push(report("column-sep", { gap, r }));
  }
  // reaching ACROSS the gutter means reaching into both columns: a line that
  // merely overruns its own column pokes into the gutter and no further
  const across = (p, l) => l.x0 < edges.end - COLUMN_EDGE_TOL
                         && l.x1 > edges.start + COLUMN_EDGE_TOL
                         && !urlOverrun(p, l, edges.end + COLUMN_EDGE_TOL);
  findings.push(...checkPageOne(doc, edges));
  const wide = [];
  for (const p of doc.pages) {
    if (p.number > doc.bodyEndPage) continue;
    const lines = solidLines(p);
    if (lines.length >= MIN_COLUMN_LINES
        && lines.filter((l) => across(p, l)).length
           > lines.length * GUTTER_SHARE) {
      wide.push(p.number);
    }
  }
  if (wide.length) {
    findings.push(report("two-column-pages", { pages: wide, r },
                         { page: wide[0], pages: wide }));
  }
  return findings;
}

// Where the two columns begin and end, over the whole document: justified
// prose starts every right-column line at the same x and ends every
// left-column line at the same x, so the DOMINANT value of each is that
// column's edge -- an indented first line, a short last line, or a float's
// cells cannot outvote it. `n` is how many lines the weaker side was measured
// on. A line spanning both columns belongs to neither and is not counted.
function columnEdges(doc) {
  const ends = new Map(), starts = new Map();
  for (const p of doc.pages) {
    const mid = p.width / 2;
    for (const l of solidLines(p)) {
      if (l.x1 < mid) tally(ends, Math.round(l.x1 * 10) / 10);
      else if (l.x0 > mid) tally(starts, Math.round(l.x0 * 10) / 10);
    }
  }
  return { end: mode(ends), start: mode(starts),
           n: Math.min(total(ends), total(starts)) };
}

// Whitespace above section headings must not be compressed: the template
// leaves >= ~12.6 pt, titlesec/savetrees-style abuse ~6-8 pt.
function checkHeadingSpace(doc, r) {
  const squeezed = [];
  for (const p of doc.pages) {
    const left = p.lines.filter((l) => l.x1 < p.width / 2);
    const right = p.lines.filter((l) => l.x0 > p.width / 2);
    for (const col of r.columns === 2 ? [left, right] : [[...p.lines]]) {
      col.sort((a, b) => a.y0 - b.y0); // top to bottom
      for (let i = 1; i < col.length; i++) {
        const above = col[i - 1], line = col[i];
        const gap = line.y0 - above.y1;
        // a run-in \paragraph{} / description label is a bold body-size
        // lead-in whose paragraph text continues on the same baseline to its
        // right (its small gap above is the template's own); a true section
        // heading stands alone on its line. (nfonts === 1 catches the case
        // where the label and its text share one extracted line.)
        const runIn = p.lines.some((n) => n !== line
          && Math.abs(n.baseline - line.baseline) < 2
          && n.x0 >= line.x1 - 2 && n.x0 < line.x0 + p.width / 2);
        // stacked headings get LaTeX's own reduced skip (\addvspace takes the
        // maximum of the pending glue, not the sum), not the author's
        const stacked = isHeading(doc, above);
        if (gap > 0 && gap < r.headingGap && line.nfonts === 1 && !runIn
            && !stacked && SECTION_RE.test(line.text) && isHeading(doc, line)) {
          squeezed.push([p.number, line]);
        }
      }
    }
  }
  if (squeezed.length < MIN_SQUEEZED) return [];
  const pages = new Set(squeezed.map(([pno]) => pno));
  return [report("heading-space",
    { n: squeezed.length, pages: [...pages] },
    { page: Math.min(...pages), pages,
      boxes: squeezed.map(([pno, l]) => [pno, asList(l)]) })];
}

// Page-1 front matter, checked three ways. The title is the large centered
// lines up top; the abstract heading marks the top of the body.
//   title-space  -- the \maketitle whitespace below the title is not trimmed.
//   front-matter -- the body does not start too high (front matter reserves
//                   its space); an empty or anonymized author block is fine.
//   anonymity    -- IF the author block names people, it should look blinded.
// The title: page 1's title-sized lines in its upper half, top down.
function titleLines(doc, r) {
  const p1 = doc.pages[0];
  const [tmin, tmax] = r.titlePt;
  return p1.lines.filter((l) => l.size >= tmin && l.size <= tmax
                             && l.y0 < p1.height / 2)
    .sort((a, b) => a.y0 - b.y0);
}

function checkFrontMatter(doc, r) {
  const p1 = doc.pages[0];
  const title = titleLines(doc, r);
  if (!title.length) return [];
  const findings = [];
  const titleBottom = Math.max(...title.map((l) => l.y1));
  const below = p1.lines.filter((l) => solid(l) && l.y0 > titleBottom)
                        .sort((a, b) => a.y0 - b.y0)[0];
  const gap = below ? below.y0 - titleBottom : null;
  doc.titleGap = gap;                 // reported in stats (threshold calibration)
  if (gap !== null && gap < r.titleGapWarn) {
    findings.push(report("title-space", { gap, r },
                         { page: 1, bbox: asList(below) }));
  }
  const abstract = p1.lines.find((l) => ABSTRACT_RE.test(l.text));
  if (abstract && abstract.y0 < r.bodyStartMin) {
    findings.push(report("front-matter", { top: abstract.y0, r },
                         { page: 1, bbox: asList(abstract) }));
  }
  // the author block sits between the title and the abstract; we only check
  // it for anonymity when it actually names someone (an empty block, or the
  // unfilled template placeholder, is allowed)
  const block = abstract
    ? p1.lines.filter((l) => solid(l) && l.y0 > titleBottom
                          && l.y1 < abstract.y0)
    : [];
  // an anonymized artifact link (anonymous.4open.science) blinds no one
  const blinded = (l) => ANON_RE.test(l.text.replace(/\S+\.\S+\/\S*/g, ""))
    || r.placeholderRe.test(l.text);
  if (!r.anonymous) {
    // camera-ready: the authors are named (when the abstract marks where the
    // author block ends, so it can be told apart)
    const shown = block.find(blinded);
    if (abstract && (shown || !block.length)) {
      findings.push(report("authors", { text: shown?.text, r },
                           { page: 1, bbox: asList(shown || title.at(-1)) }));
    }
  } else if (block.length && !block.some(blinded)) {
    const affil = block.find((l) => AFFIL_RE.test(l.text));
    const shown = affil || block[0];
    findings.push(report("anonymity", { text: shown.text, affil: !!affil },
                         { page: 1, bbox: asList(shown) }));
  } else {
    const contact = block.find((l) => CONTACT_RE.test(l.text));
    if (contact) {
      findings.push(report("anonymity-contact", { text: contact.text },
                           { page: 1, bbox: asList(contact) }));
    }
  }
  return findings;
}

// The main body must fit in the page limit. The body ends where doc.bodyEnd
// (the first appendix or References heading) begins: the CFP places the
// mandatory appendices after the body, and they do NOT count toward the
// limit. So the body fits iff that heading starts within the limit, or opens
// the very next page (the body then used exactly its limit's full pages) --
// body text before it on that page means the body ran on. Note that the top
// of a column is not the top of a page: end matter heading the RIGHT column
// still leaves a full column of body text beside it.
function checkPageLimit(doc, r) {
  const end = doc.bodyEnd;
  if (!end) return r.pages.body ? [report("page-limit-unknown", { r })] : [];
  const findings = [];
  if (!doc.endMatter.some((l) => REFS_RE.test(l.text))) {
    findings.push(report("page-limit-no-refs", { text: end.text, page: end.page },
                         { page: end.page, bbox: asList(end) }));
  }
  const n = bodyPrecedes(doc, end, true) ? end.page : end.page - 1;
  if (n < r.pages.minBody) findings.push(report("page-limit-short", { n, r }));
  const spilled = r.pages.body && (end.page > r.pages.body + 1
    || (end.page === r.pages.body + 1 && bodyPrecedes(doc, end)));
  if (spilled) {
    findings.push(report("page-limit-exceeded",
                         { text: end.text, page: end.page, r },
                         { page: end.page, bbox: asList(end) }));
  }
  return findings;
}

// Final papers, posters (and some CFPs): the whole paper, up to its last
// page with text, must fit in its total page limit (a trailing blank page
// from \cleardoublepage does not count), and a poster fill at least its
// minimum.
function checkTotalPages(doc, r) {
  if (!r.pages.total) return [];
  const n = Math.max(0, ...doc.pages.filter((p) => solidLines(p).length)
                                     .map((p) => p.number));
  if (n > r.pages.total) return [report("page-limit-total", { n, r })];
  return n < r.pages.minTotal ? [report("page-limit-total-short", { n, r })]
                             : [];
}

// Camera-ready: no page numbers, i.e. no bare number centered below the text
// block on most pages (a figure's axis label is neither alone nor centered).
function checkPageNumbers(doc, r) {
  if (r.pageNumbers !== false) return [];
  const bottom = r.blockY0 + r.blockH;
  const pages = doc.pages.filter((p) => p.lines.some((l) =>
    /^\d{1,4}$/.test(l.text.trim()) && l.y0 >= bottom
    && Math.abs((l.x0 + l.x1) / 2 - p.width / 2) <= PAGE_NUMBER_TOL))
    .map((p) => p.number);
  return pages.length >= Math.max(2, doc.pages.length / 2)
    ? [report("page-numbers", { pages }, { page: pages[0], pages })]
    : [];
}

// Body text before `end` on its page, in reading order. Only body-size prose
// counts (unless anySize): a figure or table carried over from the previous
// page is not the body running on, nor is any block of lines with a caption.
function bodyPrecedes(doc, end, anySize = false) {
  const p = doc.pages[end.page - 1];
  const column = (l) => (l.x0 > p.width / 2 ? 1 : 0);
  const blocks = [];
  for (const l of p.lines.filter((l) => column(l) < column(end)
         || (column(l) === column(end) && l.y1 <= end.y0))
       .sort((a, b) => column(a) - column(b) || a.y0 - b.y0)) {
    const prev = blocks.at(-1)?.at(-1);
    const gap = prev && column(prev) === column(l) ? l.y0 - prev.y1 : Infinity;
    if (gap > FLOAT_GAP) blocks.push([]);
    blocks.at(-1).push(l);
  }
  return blocks.some((b) => !b.some((l) => CAPTION_RE.test(l.text))
    && b.some((l) => solid(l)
      && (anySize || Math.abs(l.size - doc.bodySize) <= BODY_TOL)));
}

// After the body, the bibliography, the appendices and the CFP's sections
// (in any order) must each fit their own page budget, if any, counted from
// the page each starts on: a part runs over when it continues past that many
// pages, into the page where the next part (or the paper) ends.
function checkPartLimits(doc, r) {
  return doc.parts.filter(({ start, limit, end }) =>
    limit && end - start.page + 1 > limit)
    .map(({ start, what, limit, end }) => report("page-limit-part",
      { what, limit, from: start.page, to: end },
      { page: start.page, bbox: asList(start) }));
}

// The CFP's sections must be present (required -> error, else warning).
function checkRequiredSections(doc, r) {
  const findings = [];
  for (const { id, title, match, required } of sections(r)) {
    if (!doc.endMatter.some((l) => match.test(l.text))) {
      findings.push(report("section-missing", { rule: id, title, required }));
    }
  }
  return findings;
}

// Anonymized papers cite their own prior work in the third person. A phrase
// may break across lines, so each line is read together with the next.
function checkSelfCitation(doc, r) {
  if (!r.anonymous) return [];
  const hits = [];
  for (const p of doc.pages) {
    for (const [i, l] of p.lines.entries()) {
      const next = p.lines[i + 1]?.text || "";
      const text = l.text.endsWith("-") ? l.text.slice(0, -1) + next
                                        : `${l.text} ${next}`;
      const m = SELF_CITE_RE.exec(text);
      if (m && m.index < l.text.length) hits.push({ l, page: p.number, text: m[0] });
    }
  }
  if (!hits.length) return [];
  const pages = [...new Set(hits.map((h) => h.page))];
  return [report("anonymity-self-cite", { text: hits[0].text, pages },
                 { page: hits[0].page, pages,
                   boxes: hits.map((h) => [h.page, asList(h.l)]) })];
}

// Submissions are anonymized: no author name in the PDF metadata. A field
// that is itself blinded ("Anonymous Submission", the unfilled template
// placeholder) names nobody, so it is fine -- except in a final paper, which
// should name the authors there too (or leave the field empty).
function checkMetadata(doc, r) {
  const author = (doc.author || "").trim();
  const blinded = ANON_RE.test(author) || r.placeholderRe.test(author);
  if (!author) return [];
  if (!r.anonymous) return blinded ? [report("metadata-blinded", { author })] : [];
  return blinded ? [] : [report("metadata", { author })];
}

const CHECKS = [checkPageSize, checkTextBlock, checkUrls, checkFont, checkSizes,
                checkLeading, checkTwoColumn, checkColumnSep,
                checkHeadingSpace, checkFrontMatter, checkPageLimit,
                checkPartLimits, checkTotalPages, checkPageNumbers,
                checkRequiredSections, checkSelfCitation, checkMetadata];

// --- entry points -------------------------------------------------------------
// -----------------------------------------------------------------------------

// Open PDF bytes (ArrayBuffer or Uint8Array) as a MuPDF document.
// The caller owns it: call .destroy() when done, or keep it for rendering.
export function openDocument(data) {
  return mupdf.Document.openDocument(data, "application/pdf");
}

// Check an already-opened document; returns a JSON-able result.
export function checkDocument(mupdfDoc, rules = CONFERENCES.sec27) {
  let doc;
  try {
    if (mupdfDoc.needsPassword()) throw new Error("the file is password-protected");
    doc = analyze(mupdfDoc, rules);
    // a poster, known by its title, has its own rules (see the profile)
    const title = titleLines(doc, rules).map((l) => l.text).join(" ");
    if (rules.poster?.match.test(title)) {
      rules = Object.freeze({ ...rules, ...rules.poster, isPoster: true });
    }
  } catch (exc) {
    return { version: VERSION, ok: false, stats: {},
             findings: [report("parse", { verb: "analyze",
                                          error: exc.message })] };
  }
  const findings = CHECKS.flatMap((check) => check(doc, rules));
  findings.sort((a, b) => (a.level !== "error") - (b.level !== "error"));
  const refs = doc.endMatter.find((l) => REFS_RE.test(l.text)) || null;
  const leading = new Map();
  for (const [, gap] of bodyGaps(doc)) tally(leading, gap);
  // where the References and each present appendix begin, in page order
  const appendix = appendixStart(doc, doc.endMatter, rules);
  const landmarks = [refs, appendix, ...sections(rules).map(({ match: p }) =>
      doc.endMatter.find((l) => p.test(l.text)))]
    .filter(Boolean)
    .map((h) => ({ text: h.text.slice(0, 30), page: h.page, y: h.y0 }))
    .sort((a, b) => a.page - b.page || a.y - b.y);
  return {
    version: VERSION,
    ok: findings.length === 0,  // strict: any error or warning clears it
    findings,
    stats: {
      pages: doc.pages.length,
      body_font_pt: doc.bodySize,
      body_font_name: doc.bodyFont,
      leading_pt: leading.size ? mode(leading) : null,
      title_gap_pt: doc.titleGap === undefined ? null : doc.titleGap,
      gutter: doc.gutter || null,             // ui: measured vs allowed gutter
      refs_page: refs ? refs.page : null,
      landmarks,                              // References + appendices, by page
      body_pages_limit: rules.pages.body ?? null, // ui: "body limit" caption
      camera_ready: !!rules.cameraReady,
      poster: !!rules.isPoster,
      block_window: [rules.blockX0, rules.blockY0,   // ui: green overlay
                     rules.blockX0 + rules.blockW, rules.blockY0 + rules.blockH],
      page_boxes: doc.pages.map((p) => asList(contentBBox(p))), // ui: blue
    },
  };
}

// Convenience one-shot: open, check, clean up.
export function checkPdf(data, rules = CONFERENCES.sec27) {
  let doc = null;
  try {
    doc = openDocument(data);
  } catch (exc) {
    return { version: VERSION, ok: false, stats: {},
             findings: [report("parse", { verb: "open",
                                          error: exc.message })] };
  }
  try {
    return checkDocument(doc, rules);
  } finally {
    doc.destroy();
  }
}

// Human-readable report, shared by the CLI and the web page's copy button.
export function formatReport(name, result) {
  const out = [`== ${name} (checker v${result.version}` +
               `${result.stats.camera_ready ? ", camera-ready" : ""}` +
               `${result.stats.poster ? ", poster" : ""})`];
  const s = result.stats;
  if (s.pages) {
    const marks = s.landmarks.length
      ? s.landmarks.map((m) => `${m.text} p.${m.page}`).join(", ")
      : "no References/appendix heading found";
    out.push(`   ${s.pages} pages | body font ${num(s.body_font_pt)} pt ` +
             `(${s.body_font_name}) | leading ` +
             `${s.leading_pt === null ? "?" : num(s.leading_pt)} pt`);
    out.push(`   end matter: ${marks}`);
  }
  for (const f of result.findings) {
    out.push(`   ${f.level.toUpperCase().padEnd(7)} [${f.rule}] ${f.message}`);
  }
  const errors = result.findings.filter((f) => f.level === "error").length;
  const warnings = result.findings.length - errors;
  const verdict = errors ? "ERROR" : warnings ? "WARNING" : "PASS";
  out.push(`   ${verdict}: ${errors} error(s), ${warnings} warning(s)`);
  return out.join("\n");
}
