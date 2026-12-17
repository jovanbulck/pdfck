// The conferences a paper can be checked against, by id: the file name of
// their profile in this directory, a series and a year ("sec27"). To add
// one, copy the profile of a year of the same series (or of a conference on
// the same template) and change what its call for papers says: the newest
// year of each series is offered, and named by the series too ("sec"); the
// earlier ones stay available on the command line (--conf), to check their
// published proceedings against. A file without a year ("sec") holds what a
// series' years share.
//
// A profile holds one conference's rules, and builds on either
//   template: "usenix" | "lncs"   a template's layout (templates/), or
//   base: "<id>"                  a series' profile, in this directory,
//                                 holding what its years share
// adding or overriding fields:
//   name        required: as shown to authors, e.g. "USENIX Security '27"
//   cfp         required: the call for papers' URL
//   anonymous   submissions are double-blind (default true)
//   pages       page limits, each optional:
//                 body        the main body: up to the first section below,
//                             the references or the appendices
//                 minBody     a shorter body warns (an incomplete paper?)
//                 references  the bibliography, on its own
//                 appendices  the appendices, on their own
//                 total       everything, references and appendices included
//                 minTotal    fewer pages in all warn
//   sections    the sections the call names, after the body, each
//                 { id, title, match?, required? }:
//                 id        required: any short name for this section's
//                           finding in reports (e.g. "open-science")
//                 title     required: the section's title in the call
//                 match     a pattern for variant titles (default: the title)
//                 required  a missing section fails (default: it warns)
//   camera      final papers: fields that replace the above, plus
//                 pageNumbers: false  page numbers must be suppressed
//                 badges: true        page 1's top margin may hold badges
//                 notice: true        small print may sit below page 1's
//                                     block (a publisher's notice)
//   poster      poster papers, known by their title: { match } and fields
//                 that replace the above
// A layout field of the template may be overridden too.
const V = new URL(import.meta.url).search;
const load = async (path) => (await import(`../${path}.js${V}`)).default;

// the series offered first, by default
const FIRST = "sec";
// earlier ids, still accepted
const ALIASES = { usenix27: "sec27" };
const YEAR_RE = /^([a-z]+)(\d{2})$/;

// The ids of the conferences in this directory. The command line lists it;
// the web page reads the list the deployment writes (list.json), else the
// directory listing a local web server gives.
async function ids() {
  let files;
  if (globalThis.process?.versions?.node) {
    const { readdirSync } = await import("node:fs");
    files = readdirSync(new URL(".", import.meta.url));
  } else {
    const list = await fetch(new URL(`list.json${V}`, import.meta.url));
    files = list.ok ? await list.json()
      : [...(await (await fetch(new URL(".", import.meta.url))).text())
          .matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  }
  return files.map((f) => f.replace(/\.js$/, ""))
    .filter((id) => YEAR_RE.test(id));
}

const TEMPLATES = { usenix: await load("templates/usenix"),
                    lncs: await load("templates/lncs") };
const RULES = ["template", "base", "name", "cfp", "anonymous", "pages",
               "sections", "camera", "poster"];
const MODES = ["pageNumbers", "badges", "notice", "match"];
const PAGES = ["body", "minBody", "references", "appendices", "total",
               "minTotal"];
const SECTION = ["id", "title", "match", "required"];

// a profile with its template's or series' fields, checked for typos
async function build(id) {
  const own = await load(`conferences/${id}`);
  const known = new Set([...RULES, ...MODES,
                         ...Object.keys(TEMPLATES.usenix),
                         ...Object.keys(TEMPLATES.lncs)]);
  for (const fields of [own, own.camera, own.poster]) {
    for (const key of Object.keys(fields || {})) {
      if (!known.has(key)) throw new Error(`${id}: unknown field '${key}'`);
    }
    for (const key of Object.keys(fields?.pages || {})) {
      if (!PAGES.includes(key)) throw new Error(`${id}: unknown page limit '${key}'`);
    }
  }
  for (const section of own.sections || []) {
    for (const key of Object.keys(section)) {
      if (!SECTION.includes(key)) throw new Error(`${id}: unknown section field '${key}'`);
    }
  }
  const base = own.base ? await build(own.base)
    : own.template ? TEMPLATES[own.template] : null;
  if (!base) throw new Error(`${id}: no template or base`);
  return { ...base, ...own };
}

// a complete profile: the defaults filled in
function complete(id, profile) {
  for (const key of ["name", "cfp"]) {
    if (!profile[key]) throw new Error(`${id}: no '${key}'`);
  }
  return Object.freeze({ anonymous: true, pages: {}, sections: [],
                         ...profile });
}

const PROFILES = Object.freeze(Object.fromEntries(await Promise.all(
  (await ids()).map(async (id) => [id, complete(id, await build(id))]))));

// the newest year of each series (the last in id order), the FIRST first
const newest = {};
for (const id of Object.keys(PROFILES).sort()) newest[YEAR_RE.exec(id)[1]] = id;
const CONFERENCES = Object.freeze(Object.fromEntries(Object.entries(newest)
  .sort(([a], [b]) => (b === FIRST) - (a === FIRST) || a.localeCompare(b))
  .map(([, id]) => [id, PROFILES[id]])));
export default CONFERENCES;

// The id a name stands for, or null: a conference's id, a series' (its
// newest year), or an earlier id.
export function conferenceId(id) {
  const known = ALIASES[id] || newest[id] || id;
  return PROFILES[known] ? known : null;
}

// The rules to check a paper against: the conference's submission rules, or
// with cameraReady its rules for final papers (the profile's `camera` fields
// replace the submission ones).
export function profileFor(id, cameraReady = false) {
  const profile = PROFILES[conferenceId(id)];
  return cameraReady
    ? Object.freeze({ ...profile, ...profile.camera, cameraReady: true })
    : profile;
}
