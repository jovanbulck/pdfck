// USENIX Security '27: the CFP formatting policy, measured on the official
// template. Every threshold includes a tolerance.
const IN = 72.0; // PDF points per inch

export default Object.freeze({
  name: "USENIX Security '27",
  cfp: "https://www.usenix.org/conference/usenixsecurity27/call-for-papers",
  blockName: "7″ × 9″",

  papers: [["U.S. letter", 8.5 * IN, 11 * IN]],
  pageTol: 2.0,             // +/- tolerance allowed for PDF toolchains

  blockW: 7 * IN,           // the text block where the template puts it:
  blockH: 9 * IN,           // 0.75" side margins, 1" top margin
  blockX0: 0.75 * IN,
  blockY0: 1 * IN,
  bearingTol: 3.5,          // ink past the left/top edge (side bearing 0.6 pt,
                            // microtype protrudes a leading dash 2 pt)
  overhangTol: 3.5,         // ink past the right/bottom edge (hyphen 1.7 pt,
                            // descender 2.2 pt)
  graphicsTol: 0.25 * IN,   // graphics may bleed a bit further

  columns: 2,

  columnSep: 0.33 * IN,     // the template's gutter between the two columns
  columnSepTol: 2.0,        // (23.76 pt); it measures 23.8 pt on the nose,
                            // so the tolerance is pure measurement slack
  gutterPages: 3,           // body pages laid out without the gutter that
                            // only warn: a full-page float has no columns
                            // either. More than this is an error.

  bodyPages: 13,            // main body before References
  minBodyPages: 7,          // a shorter body warns (an incomplete paper?)

  fontRe: /times|nimbus|termes|stix|ptmr|txr/i,  // body font must be Times
  fontName: "Times Roman",
  fontPt: 10,               // body text nominal size
  fontRendered: 9.96,       // what LaTeX renders for 10 pt Times
  fontErr: 9.8,             // a 10 pt body measures ~9.96-10.1; the next
  fontWarn: 9.9,            // standard step down (9.5 pt) measures ~9.46,
                            // so only measurement noise lives in [9.8, 9.9)

  leadingPt: 12,            // single-spaced baselines, per page
  leadingErr: 11.8,         // 12 pt leading measures 12.0 on the nose;
  leadingWarn: 11.9,        // savetrees moderate 11.4, \linespread{0.99} 11.9

  abstractPt: 10,           // the template sets the abstract at body size,
  captionPt: 10,            // float captions likewise, and the run-in
  paragraphPt: 10,          // \paragraph labels likewise
  headingPt: [12, 12, 10],  // \section, \subsection, \subsubsection: the
                            // template's \large, \large and \normalsize
  sizeTol: 0.35,            // measurement noise around a nominal size

  titlePt: [13, 17],        // the \Large title is ~14.3 pt
  // the unfilled template author block ("Your N. Here", "Your Institution",
  // "Second Name", "Second Institution"): an unfilled template, not a
  // deanonymization risk, so it must not trip the anonymity check
  placeholderRe: /\byour (n\b|institution)|\bsecond (name|institution)|\bname institution\b/i,

  headingGap: 10.5,         // min whitespace above a heading; template
                            // >= ~12.6, titlesec abuse ~6-8
  titleGapPt: 30,           // whitespace below the page-1 title; the
  titleGapErr: 20,          // template's \maketitle leaves ~29.8 pt,
  titleGapWarn: 24,         // savetrees ~7
  bodyStartPt: 3.5 * IN,    // the template's front matter (title + author
  bodyStartMin: 2.8 * IN,   // block) reserves the top ~3.5", where the body
                            // (its abstract) begins. Starting above this can
                            // only come from reclaiming that reserved space.

  sections: [               // appendices (see CFP), placed after the main
                            // body and before References; they do NOT count
                            // toward the page limit (checkPageLimit ends the
                            // body at the first of these or References).
                            // [rule id, heading, detection regex, required?]
                            // (missing: required -> error, else warning)
    ["open-science", "Open Science", /open science/i, true],
    ["ethics", "Ethics / Ethical Considerations", /ethic/i, false],
  ],
  anonymous: true,          // double-blind: the anonymity checks apply

  // Final papers (camera-ready mode), per the CFP and the instructions for
  // accepted papers: authors named, at most 20 pages in all (bibliography
  // and appendices included), page numbers suppressed. Open Science stays
  // required and Ethical Considerations strongly encouraged, as above.
  camera: {
    anonymous: false,
    bodyPages: null,
    totalPages: 20,
    pageNumbers: false,
  },
});
