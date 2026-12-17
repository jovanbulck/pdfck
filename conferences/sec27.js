// USENIX Security '27 (see index.js for the fields).
export default {
  base: "sec",
  name: "USENIX Security '27",
  cfp: "https://www.usenix.org/conference/usenixsecurity27/call-for-papers",
  // appendices placed after the body, before the references; the body ends
  // at the first of them
  sections: [
    { id: "open-science", title: "Open Science", required: true },
    { id: "ethics", title: "Ethical Considerations", match: /ethic/i },
  ],
};
