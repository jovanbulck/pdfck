// USENIX Security '26 (see index.js for the fields).
export default {
  base: "sec",
  name: "USENIX Security '26",
  cfp: "https://www.usenix.org/conference/usenixsecurity26/call-for-papers",
  // appendices placed after the body, before the references (each up to
  // one page of text, which the checker does not measure); the body ends at
  // the first of them
  sections: [
    { id: "open-science", title: "Open Science", required: true },
    { id: "ethics", title: "Ethical Considerations", match: /ethic/i,
      required: true },
  ],
};
