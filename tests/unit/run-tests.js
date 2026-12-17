#!/usr/bin/env node
// Test runner: checks every PDF in <template>/pdfs/ against
// <template>/expected.json, using the profile of the conference it
// names.
//
//   node tests/unit/run-tests.js
//
// Exit code 0 when every case matches its expectation. See tests/README.md
// for how to add a case.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { checkPdf, profileFor } from "../../checker.js";

const here = (p) => new URL(p, import.meta.url);
const dirs = readdirSync(here(".")).filter((d) =>
  existsSync(here(`${d}/expected.json`)));
const cases = [];
for (const dir of dirs) {
  const spec = JSON.parse(readFileSync(here(`${dir}/expected.json`), "utf8"));
  cases.push(...spec.cases.map((c) => ({ ...c, dir, conf: spec.conf })));
}

// findings as comparable "level rule" strings
const key = ([level, rule]) => `${level} ${rule}`;
const got = (result) => result.findings.map((f) => key([f.level, f.rule]));

let failed = 0;
for (const spec of cases) {
  const pdf = readFileSync(here(`${spec.dir}/pdfs/${spec.name}.pdf`));
  // the cases are short papers: the short-body warning is off unless a case
  // sets it through "rules", which override the profile (and its page
  // limits, one by one)
  const base = profileFor(spec.conf, !!spec.cameraReady);
  const rules = { ...base, ...spec.rules,
                  pages: { ...base.pages, minBody: 0, ...spec.rules?.pages } };
  const result = checkPdf(pdf, rules);
  const problems = [];

  if (result.ok !== spec.ok) {
    problems.push(`verdict: expected ok=${spec.ok}, got ok=${result.ok}`);
  }
  if (spec.findings) { // exact multiset of findings
    const expected = spec.findings.map(key).sort();
    const actual = got(result).sort();
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      problems.push(`findings: expected [${expected}], got [${actual}]`);
    }
  }
  for (const pair of spec.must || []) { // required findings, extras allowed
    if (!got(result).includes(key(pair))) {
      problems.push(`missing required finding: ${key(pair)}`);
    }
  }
  // a column-sep finding must carry the geometry the web page draws for it
  if (result.findings.some((f) => f.rule === "column-sep")) {
    const g = result.stats.gutter;
    const width = (box) => box[2] - box[0];
    if (!g || !(width(g.measured) < width(g.allowed))) {
      problems.push("column-sep: stats.gutter missing, or not narrower than allowed");
    }
  }
  // strict JSON: an unpaired surrogate in extracted text comes out as a
  // \uD8xx escape that strict readers (jq) reject, breaking a whole batch
  if (/\\u[dD][89abAB]/.test(JSON.stringify(result))) {
    problems.push("not strict JSON: unpaired surrogate escape in the output");
  }

  const mode = spec.cameraReady ? " [camera-ready]" : "";
  if (problems.length === 0) {
    console.log(`PASS ${spec.dir}/${spec.name}${mode}  (${spec.purpose})`);
  } else {
    failed++;
    console.log(`FAIL ${spec.dir}/${spec.name}${mode}  (${spec.purpose})`);
    for (const p of problems) console.log(`     ${p}`);
    for (const f of result.findings) {
      console.log(`     reported: ${f.level} [${f.rule}] ${f.message}`);
    }
  }
}

console.log(`\n${cases.length - failed}/${cases.length} cases pass`);
process.exit(failed ? 1 : 0);
