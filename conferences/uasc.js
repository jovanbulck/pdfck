// uASC, the Microarchitecture Security Conference: what its years share (see
// uasc27.js and the like).
export default {
  template: "usenix",
  // "about 10 to 13 pages of content", the bibliography and well-marked
  // appendices not counted; no required sections
  pages: { body: 13, minBody: 10 },
  // accepted papers: at most 20 pages in all (the CFP says no more on them)
  camera: { anonymous: false, pages: { minBody: 10, total: 20 } },
};
