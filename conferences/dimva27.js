// DIMVA '27: the CFP formatting policy, measured on Springer's LNCS template
// (llncs.cls 2.25). Every threshold includes a tolerance.
const IN = 72.0; // PDF points per inch
const CM = IN / 2.54;

export default Object.freeze({
  name: "DIMVA '27",
  cfp: "https://www.dimva.org/dimva2027/#cfp",
  blockName: "12.2 × 19.3 cm",

  papers: [["U.S. letter", 8.5 * IN, 11 * IN],  // the CFP names neither, and
           ["A4", 21 * CM, 29.7 * CM]],         // the block sits alike on both
  pageTol: 2.0,             // +/- tolerance allowed for PDF toolchains

  blockW: 12.2 * CM,        // the text block where the template puts it: 1"
  blockH: 19.3 * CM,        // plus 63 pt from the left, and 115.8 pt (letter)
  blockX0: 134.77,          // or 116.8 pt (A4) from the top; halfway between,
  blockY0: 116.34,          // both fit the tolerances below
  bearingTol: 3.5,          // ink past the left/top edge (side bearing,
                            // microtype protrudes a leading dash 2 pt)
  overhangTol: 3.5,         // ink past the right/bottom edge (hyphen,
                            // descender)
  graphicsTol: 0.25 * IN,   // graphics may bleed a bit further
  overfullTol: 20,          // a few prose lines this far past the block are
                            // overfull \hboxes or wide list labels: no finding
  headZone: 28,             // the runningheads option sets a 9 pt line in the
  headPt: 9.3,              // 12 pt \headheight, 16 pt above the block

  columns: 1,

  bodyPages: 18,            // main body before the bibliography
  minBodyPages: 9,          // a shorter body warns (an incomplete paper?)
  refsPages: 5,             // then the bibliography and the appendices, in
  appendixPages: 2,         // either order (25 pages in all)
  appendixRe: /^([A-Z](\.\d{1,2})*\s+[A-Z]|Appendix\b)/,  // as \appendix
                            // letters sections, or one titled "Appendix"

  fontRe: null,             // the template's Computer Modern, or Times as in
  fontName: null,           // its sample paper: the CFP fixes no family
  fontPt: 10,               // body text nominal size
  fontRendered: 9.96,       // what LaTeX renders for 10 pt
  fontErr: 9.8,             // as for USENIX: 9.5 pt measures ~9.46, so only
  fontWarn: 9.9,            // measurement noise lives in [9.8, 9.9)

  leadingPt: 12,            // single-spaced baselines, per page
  leadingErr: 11.8,
  leadingWarn: 11.9,

  abstractPt: 9,            // the template sets the abstract \small,
  captionPt: 9,             // float captions likewise; its run-in \paragraph
  paragraphPt: null,        // labels are italic, which we do not detect
  headingPt: [12, 10, 10],  // \section, \subsection, \subsubsection: the
                            // template's \large, \normalsize and \normalsize
  refsPt: 9,                // the bibliography, \small: it has a page budget
  sizeTol: 0.35,            // measurement noise around a nominal size

  titlePt: [13, 17],        // the \Large title is ~14.3 pt
  // the unfilled template author block ("First Author", "Second Author",
  // "Third Author"), or the class's own text when \author or \institute is
  // left out ("No Author Given", "No Institute Given"): names nobody
  placeholderRe: /\b(first|second|third) author|\bno (author|institute) given\b/i,

  headingGap: 15,           // min whitespace above a heading; template
                            // >= ~19.6, compressed spacing ~7-11
  titleGapPt: 25,           // whitespace below the page-1 title; the
  titleGapErr: 17,          // template's \maketitle leaves ~25 pt
  titleGapWarn: 21,
  bodyStartPt: 2.96 * IN,   // the template's front matter (title, anonymized
  bodyStartMin: 2.45 * IN,  // author and institute) puts the abstract
                            // ~2.96" down, an empty author block ~2.56"

  sections: [],             // the CFP requires no particular section
  anonymous: true,          // double-blind: the anonymity checks apply

  // Final papers (camera-ready mode): the CFP sets no separate limits for
  // them, so the page budgets above still apply; only the authors are named.
  camera: {
    anonymous: false,
  },
});
