// DIMVA, what its years share (see dimva27.js and the like).
export default {
  template: "lncs",
  // poster papers: a title beginning with "Poster", 4 to 6 pages in all,
  // the authors named
  poster: { match: /^Poster\b/, anonymous: false,
            pages: { total: 6, minTotal: 4 } },
  // final papers: authors named, and Springer's "Check for updates" mark
  // (page 1's top margin) and copyright notice (below its block) allowed
  camera: { anonymous: false, badges: true, notice: true },
};
