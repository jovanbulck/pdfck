// USENIX Security, what its years share (see sec27.js and the like).
export default {
  template: "usenix",
  pages: { body: 13, minBody: 7 },
  // final papers: authors named, at most 20 pages in all, page numbers
  // suppressed, and the artifact evaluation badges allowed
  camera: { anonymous: false, pages: { minBody: 7, total: 20 },
            pageNumbers: false, badges: true },
};
