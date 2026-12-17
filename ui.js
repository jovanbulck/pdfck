// Browser front end: talks to the checker running in worker.js, renders the
// verdict, the findings list, and per-page thumbnails with overlays. All
// geometry from the checker is in PDF points with a top-left origin, so
// drawing on a canvas is a plain multiplication by the render scale.

// Modules are imported at the ?v=<version> URL this one was loaded at (see
// index.html), so a version bump reaches past the browser's cache.
const V = new URL(import.meta.url).search;
const { VERSION } = await import(`./version.js${V}`);
const { default: CONFERENCES, conferenceId } =
  await import(`./conferences/index.js${V}`);

const $ = (id) => document.getElementById(id);

const THUMB_SCALE = 0.36; // page thumbnails
const ZOOM_SCALE = 2.0;   // full-page zoom view
const PEEK_SCALE = 0.6;   // flagged pages, shown on hover in the overview
const COLORS = { window: "#2E7D43", content: "#2B5C8A", problem: "#B3261E" };

// --- worker plumbing: one request, one matching reply, by id -----------------
// One worker (one WASM engine) PER DOCUMENT: a fresh check never inherits
// heap growth or engine state from the previous one, and terminating the
// old worker cancels its in-flight render requests (their promises reject
// as "superseded" so stale thumbnail loops stop cleanly).

let worker = null;
let workerUsed = false; // the initial idle worker may serve the first check
let pending = new Map();
let nextId = 1;

// (Re)start the engine; resolves with the checker version once loaded.
function startWorker() {
  if (worker) {
    worker.terminate();
    for (const request of pending.values()) {
      request.reject(new Error("superseded"));
    }
    pending = new Map();
  }
  workerUsed = false;
  worker = new Worker(`worker.js?v=${VERSION}`, { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onmessage = (event) => {
      const msg = event.data;
      if (msg.type === "ready") { resolve(msg.version); return; }
      const request = pending.get(msg.id);
      if (!request) return;
      pending.delete(msg.id);
      if (msg.type === "error") request.reject(new Error(msg.message));
      else request.resolve(msg);
    };
    // a crash after startup fails whatever still waits on this engine
    worker.onerror = (event) => {
      const exc = new Error(event.message || "the checker engine crashed");
      for (const request of pending.values()) request.reject(exc);
      pending = new Map();
      reject(exc);
    };
  });
}

function ask(message, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...message, id }, transfer);
  });
}

$("status").textContent = "loading the checker (~4 MB, cached after the first visit)…";
startWorker().then(
  (version) => {
    $("status").textContent = `checker v${version} ready, waiting for a PDF`;
  },
  (exc) => {
    $("status").textContent = `checker failed to load (${exc.message}); ` +
      "check your network connection, or report this to the chairs";
  });

// --- the conference: ?conf=<id>, else the first profile ---------------------

const params = new URLSearchParams(location.search);
let conf = conferenceId(params.get("conf"));
if (!CONFERENCES[conf]) conf = Object.keys(CONFERENCES)[0];  // an offered one
// the rules for submissions, or (?mode=camera-ready) for final papers
let camera = params.get("mode") === "camera-ready";
document.querySelector(`input[name="mode"][value="${
  camera ? "camera-ready" : "submission"}"]`).checked = true;
// "DIMVA '27" or "DIMVA '27 camera-ready": the rules a report was checked against
const rulesName = () => CONFERENCES[conf].name + (camera ? " camera-ready" : "");
for (const [id, profile] of Object.entries(CONFERENCES)) {
  $("conf").add(new Option(profile.name, id, false, id === conf));
}

// Point the page's texts at the chosen conference.
function showConference() {
  const profile = CONFERENCES[conf];
  document.title = `pdfck: ${rulesName()} PDF format checker`;
  $("cfp").href = profile.cfp;
  for (const el of document.querySelectorAll(".block-name")) {
    el.textContent = profile.blockName;
  }
  for (const el of document.querySelectorAll(".gutter")) {
    el.hidden = profile.columns !== 2;
  }
}
showConference();

// Re-check what is loaded after the rules changed, and keep them in the URL.
function rulesChanged() {
  const url = new URL(location.href);
  url.searchParams.set("conf", conf);
  if (camera) url.searchParams.set("mode", "camera-ready");
  else url.searchParams.delete("mode");
  history.replaceState(history.state, "", url);
  showConference();
  if (entries.length) load(entries.map((e) => e.file));
}
$("conf").onchange = () => {
  conf = $("conf").value;
  rulesChanged();
};
for (const input of document.querySelectorAll('input[name="mode"]')) {
  input.onchange = () => {
    camera = input.value === "camera-ready";
    rulesChanged();
  };
}

// --- the PDFs: one shown in detail, or several as a batch ----------------------
// Each entry holds a dropped file and, once checked, its result. A batch is
// checked one PDF at a time, each in a fresh engine; opening one in detail
// re-opens it in the engine (for the page renders) and pauses the batch, which
// resumes on the way back to the overview.

let entries = [];    // [{file, result, error}]
let current = null;  // the entry shown in detail
let loaded = null;   // the entry whose document the engine holds
let batchRun = 0;    // bumped to stop a running batch loop
let filter = "all";
let overviewY = 0;   // where the overview was scrolled to, restored on return
let result = null;   // the result shown in detail
let report = "";     // plain-text report for the copy button

const pdfs = (files) => [...files].filter((f) =>
  f.type === "application/pdf" || /\.pdf$/i.test(f.name));

$("file").onchange = () => {
  load(pdfs($("file").files));
  $("file").value = ""; // so choosing the same files again re-checks them
};
$("drop").ondragover = (e) => { e.preventDefault(); $("drop").classList.add("over"); };
$("drop").ondragleave = () => $("drop").classList.remove("over");
$("drop").ondrop = (e) => {
  e.preventDefault();
  $("drop").classList.remove("over");
  load(pdfs(e.dataTransfer.files));
};

function load(files) {
  if (!files.length) return;
  entries = files.map((file) => ({ file, result: null, error: null }))
    .sort((a, b) => a.file.name.localeCompare(b.file.name, undefined,
                                              { numeric: true }));
  filter = "all";
  overviewY = 0;
  history.replaceState(null, "", location.pathname + location.search);
  if (entries.length === 1) showDetail(0);
  else showOverview();
}

// Check one entry in a fresh engine; the engine then holds its document.
// `wanted` says whether the caller still wants it once the file is read: a
// caller that lost out must not take the engine from the one that took over.
async function analyze(entry, wanted) {
  const data = await entry.file.arrayBuffer();
  if (!wanted()) throw new Error("superseded");
  if (workerUsed) await startWorker(); // fresh engine per document
  workerUsed = true;
  loaded = null;
  const reply = await ask({ type: "check", data, conf, camera });
  loaded = entry;
  entry.result = reply.result;
  entry.error = null;
  return reply.result;
}

// --- the batch overview --------------------------------------------------------

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function levelOf(entry) {
  if (entry.error) return "error";
  if (!entry.result) return "pending";
  const levels = entry.result.findings.map((f) => f.level);
  return levels.includes("error") ? "error"
    : levels.includes("warning") ? "warning" : "ok";
}

function showOverview() {
  current = null;
  result = null;
  $("detail").hidden = true;
  $("batch").hidden = false;
  $("papers").replaceChildren(...entries.map(row));
  $("peek").hidden = true;
  showFilters();
  scrollTo(0, overviewY);
  runBatch();
}

async function runBatch() {
  const run = ++batchRun;
  for (const [i, entry] of entries.entries()) {
    if (entry.result || entry.error) continue;
    $("status").textContent =
      `checking ${i + 1} of ${entries.length}: ${entry.file.name}…`;
    try {
      await analyze(entry, () => run === batchRun);
    } catch (exc) {
      if (exc.message === "superseded" || run !== batchRun) return;
      entry.error = exc.message;
    }
    if (run !== batchRun) return;
    // render the flagged pages while the engine still holds this document
    entry.peeks = new Map();
    const r = entry.result;
    for (let p = 1; r?.stats.page_boxes && p <= r.stats.pages; p++) {
      if (pageLevel(r, p) === "ok") continue;
      try {
        entry.peeks.set(p, await renderPage(p, PEEK_SCALE, r));
      } catch (exc) {
        if (exc.message === "superseded" || run !== batchRun) return;
        // previews are extras: one that fails must not stall the batch
        console.warn(`${entry.file.name}: page ${p} preview failed:`, exc);
        break;
      }
      if (run !== batchRun) return;
    }
    entry.row.replaceWith(row(entry));
    showFilters();
  }
  $("status").textContent = `${plural(entries.length, "PDF")} checked ` +
    `against the ${rulesName()} rules`;
}

// One overview row: mark, name, rules tripped, page strip, counts.
function row(entry) {
  const level = levelOf(entry);
  const r = entry.result;
  const item = document.createElement("li");
  item.dataset.level = level;
  item.hidden = !shown(level);
  const button = document.createElement(r || entry.error ? "button" : "div");
  button.className = `paper ${level}`;
  const mark = { ok: "✓", warning: "!", error: "✗", pending: "…" }[level];
  button.innerHTML = `<span class="mark ${level}" aria-hidden="true">${mark}</span>` +
    '<span class="name"></span><span class="strip"></span>' +
    '<span class="rules"></span><span class="count"></span>';
  button.querySelector(".name").textContent = entry.file.name;
  const rules = button.querySelector(".rules");
  const count = button.querySelector(".count");
  if (entry.error) {
    rules.innerHTML = '<span class="note"></span>';
    rules.firstChild.textContent = `could not analyze: ${entry.error}`;
    count.textContent = "not checked";
  } else if (!r) {
    count.textContent = "waiting";
  } else {
    const errors = r.findings.filter((f) => f.level === "error").length;
    const warnings = r.findings.length - errors;
    count.textContent = r.findings.length
      ? [errors && plural(errors, "error"), warnings && plural(warnings, "warning")]
        .filter(Boolean).join(", ")
      : "no issues";
    // each rule once, at its worst level, errors first
    const worst = new Map();
    for (const f of r.findings) {
      if (worst.get(f.rule) !== "error") worst.set(f.rule, f.level);
    }
    for (const [rule, lvl] of [...worst].sort((a, b) =>
      (a[1] === "error" ? 0 : 1) - (b[1] === "error" ? 0 : 1))) {
      const tag = document.createElement("span");
      tag.className = lvl;
      tag.textContent = rule;
      rules.appendChild(tag);
    }
    const strip = button.querySelector(".strip");
    strip.title = `${plural(r.stats.pages || 0, "page")}`;
    for (let p = 1; p <= (r.stats.pages || 0); p++) {
      const cell = document.createElement("i");
      const lvl = pageLevel(r, p);
      if (lvl !== "ok") cell.className = lvl;
      const peek = entry.peeks?.get(p);
      if (peek) {
        cell.onmouseenter = (e) => {
          const box = $("peek");
          box.replaceChildren(peek);
          box.style.left = `${Math.max(8, e.clientX - peek.width - 16)}px`;
          box.style.top = `${Math.max(8, Math.min(e.clientY - peek.height / 2,
                                                  innerHeight - peek.height - 8))}px`;
          box.hidden = false;
        };
        cell.onmouseleave = () => { $("peek").hidden = true; };
      }
      strip.appendChild(cell);
      if (p === r.stats.body_pages_limit && p < r.stats.pages) {
        strip.appendChild(document.createElement("b"));
      }
    }
  }
  if (r || entry.error) {
    button.onclick = () => {
      overviewY = scrollY;
      history.pushState({ paper: entries.indexOf(entry) }, "");
      showDetail(entries.indexOf(entry));
    };
  }
  item.appendChild(button);
  entry.row = item;
  return item;
}

const FILTERS = [["all", "All"], ["error", "Errors"], ["warning", "Warnings"],
                 ["ok", "Passed"]];
const shown = (level) => filter === "all" || level === filter;

function showFilters() {
  // the summary and the CSV export wait until every paper has a verdict
  const waiting = entries.some((e) => levelOf(e) === "pending");
  for (const id of ["copy-all", "csv"]) {
    $(id).disabled = waiting;
    $(id).title = waiting ? "available once every PDF is checked" : "";
  }
  const n = (key) => entries.filter((e) => key === "all" || levelOf(e) === key).length;
  $("filters").replaceChildren(...FILTERS.map(([key, label]) => {
    const button = document.createElement("button");
    button.setAttribute("aria-pressed", String(filter === key));
    button.innerHTML = `${label} <span class="n">${n(key)}</span>`;
    button.onclick = () => {
      filter = key;
      for (const e of entries) e.row.hidden = !shown(levelOf(e));
      showFilters();
    };
    return button;
  }));
}

$("copy-all").onclick = () => {
  const lines = entries.map((e) => {
    const level = levelOf(e);
    const tag = { ok: "PASS", warning: "WARN", error: "FAIL" }[level];
    const rules = e.error ? `could not analyze: ${e.error}`
      : [...new Set(e.result.findings.map((f) => f.rule))].join(", ");
    return `${tag}  ${e.file.name}${rules ? `  (${rules})` : ""}`;
  });
  copy($("copy-all"), [`${rulesName()} format checker v${VERSION}: ` +
    `${plural(entries.length, "PDF")}`, ...lines].join("\n"));
};

// The overview as CSV: HotCRP paper id (from names like dimva27r1-paper12.pdf
// or sec27-final12.pdf; the column is left out when no name carries one),
// file name, verdict, the rules tripped and the findings in full, one per line.
const hotcrpId = (name) => name.match(/(?:^|[-_])(?:paper|final)(\d+)(?!\d)/i)?.[1];
const csvField = (v) => /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

$("csv").onclick = () => {
  const ids = entries.map((e) => hotcrpId(e.file.name) ?? "");
  const withId = ids.some(Boolean);
  const rows = entries.map((e, i) => {
    const verdict = e.error ? "ERROR"
      : { ok: "PASS", warning: "WARN", error: "FAIL", pending: "PENDING" }[levelOf(e)];
    const findings = e.result?.findings ?? [];
    const rules = [...new Set(findings.map((f) => f.rule))].join(" ");
    const details = e.error ? `could not analyze: ${e.error}`
      : findings.map((f) => `${f.level.toUpperCase()} [${f.rule}] ${f.message}`).join("\n");
    return [...(withId ? [ids[i]] : []), e.file.name, verdict, rules, details];
  });
  const head = [...(withId ? ["id"] : []), "filename", "verdict", "rules", "details"];
  const text = [head, ...rows].map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = `${conf}${camera ? "-camera-ready" : ""}-format-check.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
};

// --- the detail view of one PDF -----------------------------------------------

async function showDetail(i) {
  batchRun++;          // pause the batch while one paper is open
  const entry = entries[i];
  current = entry;
  $("batch").hidden = true;
  $("detail").hidden = false;
  $("detail-nav").hidden = entries.length < 2;
  $("pos").textContent = `${i + 1} of ${entries.length}`;
  $("prev").disabled = i === 0;
  $("next").disabled = i === entries.length - 1;
  for (const id of ["findings", "pages"]) $(id).innerHTML = "";
  $("pages").classList.remove("hideok");
  $("hideok").checked = false;
  $("verdict").style.display = "none";
  $("toolbar").style.display = "none";
  $("hint").hidden = true;
  scrollTo(0, 0);
  $("status").textContent = `analyzing ${entry.file.name}…`;
  try {
    // the engine must hold this document to render its pages
    const r = loaded === entry ? entry.result
      : await analyze(entry, () => current === entry);
    if (current !== entry) return;
    result = r;
    $("status").textContent = "";
    show(r, entry.file.name);
  } catch (exc) {
    if (exc.message === "superseded" || current !== entry) return;
    entry.error = exc.message;
    $("status").textContent = `could not analyze this PDF: ${exc.message}`;
  }
}

$("back").onclick = () => {
  if (history.state?.paper !== undefined) history.back();
  else showOverview();
};
const step = (d) => {
  const i = entries.indexOf(current) + d;
  history.replaceState({ paper: i }, "");
  showDetail(i);
};
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
addEventListener("popstate", (e) => {
  if (entries.length < 2) return;
  if (e.state?.paper !== undefined) showDetail(e.state.paper);
  else showOverview();
});

// --- presenting the result ----------------------------------------------------

// Worst finding level on page p of result r: "error" > "warning" > "ok".
function pageLevel(r, p) {
  const levels = r.findings
    .filter((f) => f.page === p || (f.pages || []).includes(p))
    .map((f) => f.level);
  return levels.includes("error") ? "error"
    : levels.includes("warning") ? "warning" : "ok";
}

function show(r, fileName) {
  const errors = r.findings.filter((f) => f.level === "error").length;
  const warnings = r.findings.length - errors;
  const endMatter = (r.stats.landmarks || []).length
    ? r.stats.landmarks.map((m) => `${m.text} p.${m.page}`).join(", ")
    : "none found";
  const stats = `${errors} error(s), ${warnings} warning(s)` +
    (r.stats.pages ? ` · ${r.stats.pages} pages · body font ${r.stats.body_font_pt} pt` +
      ` · leading ${r.stats.leading_pt} pt · end matter: ${endMatter}` : "") +
    ` · checker v${r.version}`;
  const level = errors ? "fail" : warnings ? "warn" : "pass";
  $("verdict").style.display = "flex";
  $("verdict").className = level;
  $("vbadge").textContent = { fail: "✗", warn: "!", pass: "✓" }[level];
  $("vtitle").textContent = (entries.length > 1 ? `${fileName}: ` : "") + (errors
    ? `${errors} error(s) found, please investigate below`
    : warnings
      ? `${warnings} warning(s) found, please check them below`
      : "No formatting issues found");
  $("stats").textContent = stats;
  $("hint").hidden = r.findings.length === 0;

  const messages = r.findings.map((f) => `${f.level.toUpperCase()} [${f.rule}] ${f.message}`);
  report = [`${rulesName()}${r.stats.poster ? " poster" : ""} format ` +
            `checker v${r.version}: ${fileName}`,
            `${errors ? "ERROR" : warnings ? "WARNING" : "PASS"}: ${stats}`,
            ...messages].join("\n");

  for (const [i, f] of r.findings.entries()) {
    const item = document.createElement("li");
    item.className = f.level;
    const tag = document.createElement("span");
    tag.className = "rule";
    tag.textContent = f.rule;
    item.append(tag, messages[i].replace(`${f.level.toUpperCase()} [${f.rule}] `, ""));
    $("findings").appendChild(item);
  }
  if (r.stats.page_boxes) renderAllPages();
}

// Ask the worker for one page as a PNG and draw it plus the overlays:
// the allowed text-block window (green), this page's measured content (blue),
// any findings located on it (red), and the gutter between the columns -- the
// width the template gives it (green) against the width measured (blue, or red
// when it is one of the findings).
async function renderPage(p, scale, r = result) {
  const reply = await ask({ type: "render", page: p, scale });
  const bitmap = await createImageBitmap(new Blob([reply.png], { type: "image/png" }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const rect = ([x0, y0, x1, y1], color, dash) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(dash || []);
    ctx.strokeRect(x0 * scale, y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale);
  };
  rect(r.stats.block_window, COLORS.window, [4, 3]);
  if (r.stats.page_boxes[p - 1]) rect(r.stats.page_boxes[p - 1], COLORS.content);
  const gutter = r.stats.gutter;
  if (gutter) {
    const narrowed = r.findings.some((f) => f.rule === "column-sep");
    rect(gutter.allowed, COLORS.window, [4, 3]);
    rect(gutter.measured, narrowed ? COLORS.problem : COLORS.content);
  }
  for (const f of r.findings) {
    if (f.page === p && f.bbox) rect(f.bbox, COLORS.problem);
    for (const [pg, b] of f.boxes || []) {
      if (pg === p) rect(b, COLORS.problem);
    }
  }
  return canvas;
}

async function renderAllPages() {
  $("toolbar").style.display = "flex";
  const marks = { ok: "✓", warning: "!", error: "✗" };
  const r = result; // a newer check supersedes this loop
  for (let p = 1; p <= r.stats.pages; p++) {
    const level = pageLevel(r, p);
    const figure = document.createElement("figure");
    figure.className = level === "ok" ? "ok" : "";
    let canvas;
    try {
      canvas = await renderPage(p, THUMB_SCALE);
    } catch (exc) {
      if (exc.message === "superseded") return;
      throw exc;
    }
    if (result !== r) return;
    canvas.onclick = () => openZoom(p);
    figure.appendChild(canvas);
    figure.insertAdjacentHTML("beforeend",
      `<span class="mark ${level}">${marks[level]}</span>`);
    const caption = document.createElement("figcaption");
    caption.textContent = `p.${p}` +
      (p === result.stats.body_pages_limit ? " · body limit" : "");
    figure.appendChild(caption);
    $("pages").appendChild(figure);
  }
}

// --- zoom overlay: click a page, flip through with arrow keys ------------------

let zoomPage = null;

async function openZoom(p) {
  zoomPage = p;
  let canvas;
  try {
    canvas = await renderPage(p, ZOOM_SCALE);
  } catch (exc) {
    if (exc.message === "superseded") return;
    throw exc;
  }
  if (zoomPage !== p) return; // a newer page was requested while rendering
  $("zoom").replaceChildren(canvas);
  $("zoom").insertAdjacentHTML("beforeend",
    `<div class="hint">page ${p} of ${result.stats.pages} · ` +
    "← → to flip through, click or Esc to close</div>");
  const wasOpen = $("zoom").style.display === "block";
  $("zoom").style.display = "block";
  if (wasOpen) $("zoom").scrollTop = 0;
}

$("zoom").onclick = () => {
  zoomPage = null;
  $("zoom").style.display = "none";
  $("zoom").replaceChildren();
};

addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("zoom").onclick();
  if (zoomPage === null) return;
  if (e.key === "ArrowRight" && zoomPage < result.stats.pages) {
    e.preventDefault();
    openZoom(zoomPage + 1);
  }
  if (e.key === "ArrowLeft" && zoomPage > 1) {
    e.preventDefault();
    openZoom(zoomPage - 1);
  }
});

// --- toolbar ------------------------------------------------------------------

// Copy text and confirm on the button that did it.
async function copy(button, text) {
  await navigator.clipboard.writeText(text);
  const label = button.querySelector("span");
  const was = label.textContent;
  button.classList.add("done");
  label.textContent = "Copied";
  setTimeout(() => {
    button.classList.remove("done");
    label.textContent = was;
  }, 1500);
}

$("copy").onclick = () => copy($("copy"), report);

$("hideok").onchange = () =>
  $("pages").classList.toggle("hideok", $("hideok").checked);
