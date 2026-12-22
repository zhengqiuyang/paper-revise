"use strict";
const $ = (id) => document.getElementById(id),
  data = JSON.parse($("payload").textContent),
  rows = data.rows,
  key = "paper-revise-v1:" + data.original + ":" + data.sha,
  type =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  zip = Uint8Array.from(atob(data.pack), (c) => c.charCodeAt(0)),
  enc = new TextEncoder(),
  xml = zip.subarray(data.start, data.end),
  pad = (k) => String(k).padStart(2, "0"),
  join = (r, s) =>
    r[s]
      .map((p, j) => p + (j < r.key.length ? "⟦" + r.key[j] + "⟧" : ""))
      .join(""),
  base = rows.map((r) => join(r, "rev")),
  before = rows.map((r) => r.old),
  words = (x) => x.trim().split(/\s+/).filter(Boolean).length,
  same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let cur = 0,
  text = base.slice(),
  done = rows.map(() => false),
  lastSaved = "",
  lastDigest = "",
  durable = true,
  handle = null,
  stamp = "",
  busy = false,
  timer,
  error = "",
  composition = false,
  version = 0;
const hist = rows.map(() => []),
  changed = (k) => text[k] !== base[k];
try {
  let p = JSON.parse(localStorage.getItem(key) || "null");
  if (
    p &&
    p.text?.length === rows.length &&
    p.text.every((x) => typeof x === "string") &&
    p.done?.length === rows.length
  ) {
    text = p.text;
    done = p.done;
    cur = rows[p.cur] ? p.cur : 0;
    lastDigest = p.digest || "";
    lastSaved = p.lastSaved || "";
  }
} catch {
  durable = false;
}
function cache() {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ text, done, cur, digest: lastDigest, lastSaved }),
    );
  } catch {
    durable = false;
  }
}
// Store manuscript text in a single canonical form, independent of the display language.
const languageKey = "paper-revise:language";
let lang = /^zh\b/i.test(navigator.language) ? "zh" : "en";
try {
  const stored = localStorage.getItem(languageKey);
  if (stored === "en" || stored === "zh") lang = stored;
} catch {
  /* Offline reviews still work without persistent storage. */
}
function t(id, params = {}) {
  return data.ui[lang][id].replace(/\{(\w+)\}/g, (_, key) =>
    String(params[key]),
  );
}
function local(value) {
  return typeof value === "string"
    ? value
    : value[lang] || value.en || value.zh;
}
function labels(row) {
  const messages = [
    local(row.reason),
    ...row.messages.map((code) => t(code)),
  ].filter(Boolean);
  return [
    row.section || t("body"),
    local(row.title),
    messages.join(" ") || t("guidance"),
  ];
}
function wordCount(s) {
  const n = words(s);
  return n === 1 ? t("oneWord") : t("words", { n });
}
// Only translate generated labels, never a formula, quotation or reference field.
function markers(row, value, from, to) {
  if (!row.markers || from === to) return value;
  let n = 0;
  return value.replace(/⟦([^⟦⟧]*)⟧/g, (match, label) => {
    const id = row.markers[n++];
    return id && label === data.ui[from][id]
      ? "⟦" + data.ui[to][id] + "⟧"
      : match;
  });
}
function refreshLanguage() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = "Paper Revise · " + t("page");
  for (const el of document.querySelectorAll("[data-i18n]"))
    el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-aria]"))
    el.setAttribute("aria-label", t(el.dataset.aria));
  for (const button of document.querySelectorAll("[data-lang]"))
    button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
  $("search").placeholder = t("placeholder");
  $("file").textContent = t("file", { file: data.name });
}
for (const button of document.querySelectorAll("[data-lang]")) {
  button.onclick = () => {
    if (lang === button.dataset.lang || composition) return;
    lang = button.dataset.lang;
    try {
      localStorage.setItem(languageKey, lang);
    } catch {}
    refreshLanguage();
    renderRow(false);
  };
}
class ReviewError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function parse(r, v) {
  if (r.readonly) {
    if (v !== r.rev[0]) throw new ReviewError("readError");
    return [v];
  }
  if (!v.trim() || /[\x00-\x08\x0b-\x1f\ufffe\uffff]/.test(v))
    throw new ReviewError("empty");
  let a = v.split(/⟦[^⟦⟧]*⟧/g);
  if (
    a.length !== r.key.length + 1 ||
    a.some((s, j) => /[⟦⟧]/.test(s) || (!r.ids[j].length && s !== "")) ||
    a
      .map((s, j) => s + (j < r.key.length ? "⟦" + r.key[j] + "⟧" : ""))
      .join("") !== v
  )
    throw new ReviewError("markers");
  return a;
}
function invalid() {
  for (let j = 0; j < rows.length; j++) {
    try {
      parse(rows[j], text[j]);
    } catch (e) {
      return t("invalid", { n: pad(j + 1), reason: t(e.code || "failed") });
    }
  }
  return "";
}
const tab = Array.from({ length: 256 }, (_, x) => {
  for (let n = 0; n < 8; n++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0);
  return x >>> 0;
});
function crc(arr) {
  let c = -1;
  for (let b of arr) c = (c >>> 8) ^ tab[(c ^ b) & 255];
  return (c ^ -1) >>> 0;
}
function build(v) {
  let edits = [];
  rows.forEach((r, i) => {
    if (v[i] === base[i]) return;
    const parts = parse(r, v[i]);
    parts.forEach((s, j) => {
      if (s === r.rev[j]) return;
      r.ids[j].forEach(([start, end], k) =>
        edits.push({ start, end, value: k ? "" : s }),
      );
    });
  });
  // Only replace text nodes explicitly mapped by the generator.
  let cursor = 0,
    chunks = [];
  for (let { start, end, value } of edits.sort((a, b) => a.start - b.start)) {
    if (start < cursor || end <= start || end > xml.length)
      throw new ReviewError("indexError");
    chunks.push(xml.subarray(cursor, start));
    let escaped = value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    chunks.push(enc.encode('<w:t xml:space="preserve">' + escaped + "</w:t>"));
    cursor = end;
  }
  chunks.push(xml.subarray(cursor));
  let body = new Uint8Array(chunks.reduce((n, x) => n + x.length, 0)),
    at = 0;
  for (let x of chunks) {
    body.set(x, at);
    at += x.length;
  }
  if (
    new DOMParser()
      .parseFromString(new TextDecoder().decode(body), "application/xml")
      .querySelector("parsererror")
  )
    throw new ReviewError("xmlError");
  // Update the uncompressed document member and ZIP directory start.
  let start = zip.slice(0, data.start),
    end = zip.slice(data.end),
    size = body.length,
    sum = crc(body);
  function write(buf, n, v) {
    new DataView(buf.buffer).setUint32(n, v, true);
  }
  for (let [buf, n] of [
    [start, data.pos + 14],
    [end, data.ci + 16],
  ]) {
    write(buf, n, sum);
    write(buf, n + 4, size);
    write(buf, n + 8, size);
  }
  write(end, end.length - 6, start.length + size);
  return new Blob([start, body, end], { type });
}
function status() {
  let issue = invalid(),
    dirty =
      JSON.stringify(text) !== lastSaved &&
      (!same(text, base) || lastSaved !== "");
  $("issue").textContent = issue;
  $("issue").className = issue ? "warning" : "";
  $("export").disabled = !!issue;
  $("sync").disabled = busy;
  $("sync").textContent = t(handle ? "syncSettings" : "sync");
  $("status").textContent = t(
    busy
      ? "saving"
      : issue
        ? "fix"
        : error
          ? "paused"
          : handle
            ? dirty
              ? "waiting"
              : "saved"
            : !durable
              ? "volatile"
              : dirty
                ? "draft"
                : "offline",
  );
  $("tip").className = "tip" + (error ? " warning" : handle ? " sync" : "");
  const savedAt = stamp
    ? "  " +
      t("last", {
        time: stamp.toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-GB", {
          hour12: false,
        }),
      })
    : "";
  $("tip").textContent = error
    ? t(error) + " " + t("safe")
    : handle
      ? t("enabled", { file: handle.name }) + savedAt
      : t("tip") + " " + t(durable ? "remember" : "warning");
}
function visible() {
  let q = $("search").value.trim().toLowerCase(),
    f = $("filter").value;
  return rows
    .map((r, j) => j)
    .filter(
      (j) =>
        (f === "all" ||
          (f === "todo" && !done[j]) ||
          (f === "ok" && done[j]) ||
          (f === "edit" && changed(j))) &&
        [...labels(rows[j]), before[j], text[j]]
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
}
function menu(scroll = false) {
  let n = done.filter(Boolean).length;
  $("progress").max = rows.length;
  $("progress").value = n;
  $("count").textContent = t("progress", { n, total: rows.length });
  let last = "",
    box = $("list"),
    y = box.scrollTop;
  box.replaceChildren();
  for (let k of visible()) {
    let [s, title] = labels(rows[k]);
    if (s !== last) {
      let h = document.createElement("h4");
      h.textContent = s;
      box.append(h);
      last = s;
    }
    let b = document.createElement("button");
    for (let [tag, v] of [
      ["small", pad(k + 1)],
      ["span", title],
      ["b", (changed(k) ? "● " : "") + (done[k] ? "✓" : "")],
    ]) {
      let el = document.createElement(tag);
      el.textContent = v;
      b.append(el);
    }
    if (k === cur) b.className = "chosen";
    b.onclick = () => {
      openRow(k);
      $("side").classList.remove("visible");
    };
    box.append(b);
  }
  if (!box.children.length) box.textContent = t("none");
  box.scrollTop = y;
  if (scroll && innerWidth > 870)
    box.querySelector(".chosen")?.scrollIntoView({ block: "nearest" });
}
let compare = false;
function fit() {
  let e = $("edit");
  if (e.hidden) return;
  e.style.flex = "none";
  e.style.height = "auto";
  e.style.height = Math.max(e.scrollHeight, 235) + 5 + "px";
  e.style.flex = "auto";
}
function differences() {
  let left = before[cur],
    right = text[cur].replace(/⟦([^⟦⟧]*)⟧/g, (_, label) => label);
  if (rows[cur].markers) {
    let k = 0;
    right = text[cur].replace(/⟦([^⟦⟧]*)⟧/g, (_, label) =>
      rows[cur].markers[k++] ? "" : label,
    );
  }
  $("edit").hidden = compare;
  $("marked").hidden = !compare;
  $("diff").textContent = t(compare ? "back" : "diff");
  $("diff").setAttribute("aria-pressed", String(compare));
  $("hint").textContent = rows[cur].key.length && !compare ? t("hint") : "";
  if (!compare) {
    $("old").textContent = left || t("added");
    requestAnimationFrame(fit);
    return;
  }
  const wordsOf = (s) => s.match(/\s+|[A-Za-z0-9_’'-]+|[^\s]/gu) || [],
    a = wordsOf(left),
    b = wordsOf(right);
  let x = a.filter((t) => t.trim()),
    y = b.filter((t) => t.trim()),
    mx = new Set(),
    my = new Set();
  if (x.length * y.length <= 1200000 && x.length && y.length) {
    let m = Array.from(
      { length: x.length + 1 },
      () => new Uint16Array(y.length + 1),
    );
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        m[i][j] =
          x[i] === y[j]
            ? 1 + m[i + 1][j + 1]
            : Math.max(m[i + 1][j], m[i][j + 1]);
    for (let i = 0, j = 0; i < x.length && j < y.length; ) {
      if (x[i] === y[j]) {
        mx.add(i++);
        my.add(j++);
      } else if (m[i + 1][j] > m[i][j + 1]) i++;
      else j++;
    }
  }
  function paint(box, parts, set) {
    let h = 0;
    box.replaceChildren();
    for (let t of parts) {
      if (!t.trim() || set.has(h++)) box.append(t);
      else {
        let tag = document.createElement("mark");
        tag.textContent = t;
        box.append(tag);
      }
    }
  }
  if (!x.length || !y.length || x.length * y.length <= 1200000) {
    paint($("old"), a, mx);
    paint($("marked"), b, my);
  } else {
    $("old").textContent = left;
    $("marked").textContent = right;
    $("hint").textContent = t("long");
  }
}
$("diff").onclick = () => {
  compare = !compare;
  differences();
};
$("marked").onclick = () => {
  compare = false;
  differences();
  $("edit").focus();
};
$("marked").onkeydown = (e) => {
  if (e.key === "Enter") $("marked").click();
};
$("issue").onclick = () => {
  let m = invalid().match(/[0-9]+/);
  if (m) {
    compare = false;
    openRow(Number(m[0]) - 1);
  }
};

function actions() {
  $("mark").textContent = done.every(Boolean)
    ? t("allDone", { total: rows.length })
    : (changed(cur) ? t("changed") + "　" : "") +
      (done[cur] ? "✓ " + t("ok") : t("todo"));
  $("wcB").textContent = wordCount(text[cur]);
  $("check").textContent = t(done[cur] ? "markTodo" : "markOk");
  $("orig").disabled =
    !rows[cur].restore || text[cur] === join(rows[cur], "restore");
  $("reset").disabled = !changed(cur);
  $("undo").disabled = !hist[cur].length;
  $("go").textContent = done.every((a, j) => a || cur === j)
    ? t("finish")
    : t("go");
  $("prev").disabled = cur === 0;
  $("next").disabled = cur === rows.length - 1;
  status();
}
function renderRow(scroll) {
  const row = rows[cur],
    [section, title, reason] = labels(row);
  $("where").textContent = section + "　" + pad(cur + 1) + " / " + rows.length;
  $("heading").textContent = title;
  $("note").textContent = reason;
  const displayed = markers(row, text[cur], "zh", lang);
  if ($("edit").value !== displayed) $("edit").value = displayed;
  $("wcA").textContent = wordCount(before[cur]);
  $("edit").readOnly = row.readonly;
  document.querySelector("label[for=edit]").textContent = t(
    row.readonly ? "readonly" : "editable",
  );
  menu(scroll);
  actions();
  differences();
}
function openRow(j) {
  cur = j;
  renderRow(true);
  cache();
  $("main").scrollTop = 0;
}
function change(v, history = true) {
  if (rows[cur].readonly || v === text[cur]) return;
  if (history) {
    hist[cur].push(text[cur]);
    if (hist[cur].length > 120) hist[cur].shift();
  }
  text[cur] = v;
  done[cur] = false;
  version++;
  cache();
  menu();
  actions();
  if (!composition) delay();
}
function apply(s, history = true) {
  $("edit").value = markers(rows[cur], s, "zh", lang);
  change(s, history);
  if (compare) differences();
  fit();
}
$("edit").oninput = (e) => {
  let s = e.target.value.replace(/[\r\n\t]+/g, " ");
  if (s !== e.target.value) e.target.value = s;
  change(markers(rows[cur], s, lang, "zh"));
  fit();
};
$("edit").oncompositionstart = () => {
  composition = true;
  clearTimeout(timer);
};
$("edit").oncompositionend = () => {
  composition = false;
  delay();
};
$("orig").onclick = () => apply(join(rows[cur], "restore"));
$("reset").onclick = () => apply(base[cur]);
$("undo").onclick = () => apply(hist[cur].pop(), false);

$("pick").onclick = () => $("side").classList.toggle("visible");
$("filter").onchange = $("search").oninput = () => menu();
$("prev").onclick = () => openRow(cur - 1);
$("next").onclick = () => openRow(cur + 1);
$("check").onclick = () => {
  done[cur] = !done[cur];
  cache();
  menu();
  actions();
};
$("go").onclick = () => {
  done[cur] = true;
  cache();
  let n = done.findIndex((v, k) => k > cur && !v);
  if (n < 0) n = done.indexOf(false);
  if (n >= 0) openRow(n);
  else {
    menu();
    actions();

    if (!handle) $("sync").click();
  }
};
window.addEventListener("resize", fit);

const opts = {
  types: [
    {
      get description() {
        return t("fileType");
      },
      accept: { [type]: [".docx"] },
    },
  ],
  excludeAcceptAllOption: true,
};
const digest = async (blob) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
const defaultName = data.name.replace(/\.docx$/i, "") + "-reviewed.docx";
function delay() {
  clearTimeout(timer);
  if (handle && !invalid()) timer = setTimeout(() => save(), 950);
}
function fail(e) {
  if (e.name === "AbortError") {
    status();
    return;
  }
  handle = null;
  error = e instanceof ReviewError ? e.code : "failed";
  status();
}
async function save(first = false) {
  if (!handle || invalid() || busy || composition) return;
  let h = handle,
    seq = version,
    v = text.slice(),
    s = JSON.stringify(v);
  if (!first && s === lastSaved) return;
  busy = true;
  status();
  try {
    let blob = build(v),
      expected = await digest(blob);
    let old = await h.getFile();
    if ((await digest(old)) !== lastDigest) throw new ReviewError("conflict");
    let stream = await h.createWritable();
    try {
      await stream.write(blob);
      await stream.close();
    } catch (e) {
      try {
        await stream.abort();
      } catch {}
      throw e;
    }
    if ((await digest(await h.getFile())) !== expected)
      throw new ReviewError("verification");
    lastDigest = expected;
    lastSaved = s;
    stamp = new Date();
    cache();
  } catch (e) {
    fail(e);
  } finally {
    busy = false;
    status();
    if (version !== seq) delay();
  }
}
async function connect(fresh) {
  if (busy) return;
  if (invalid()) {
    $("dialog").close();
    status();
    return;
  }
  $("dialog").close();
  clearTimeout(timer);
  busy = true;
  error = "";
  status();
  try {
    let h = fresh
      ? await window.showSaveFilePicker({ ...opts, suggestedName: defaultName })
      : (await window.showOpenFilePicker({ ...opts, multiple: false }))[0];
    if (!/\.docx$/i.test(h.name)) throw new ReviewError("fileTypeError");
    let file = await h.getFile(),
      sum = await digest(file);
    if (fresh && file.size !== 0) throw new ReviewError("exists");
    if (
      !fresh &&
      sum !== data.sha &&
      sum !== lastDigest &&
      sum !== (await digest(build(text)))
    )
      throw new ReviewError("wrongVersion");
    if (
      !fresh &&
      sum !== (await digest(build(text))) &&
      (sum !== data.sha || !same(text, base)) &&
      !confirm(t("confirmLink", { file: h.name }))
    )
      return;
    if ((await h.requestPermission({ mode: "readwrite" })) !== "granted")
      throw new ReviewError("permission");
    handle = h;
    lastDigest = sum;
    stamp = "";
    if (
      !fresh &&
      ((sum === data.sha && same(text, base)) ||
        sum === (await digest(build(text))))
    ) {
      lastSaved = JSON.stringify(text);
      cache();
      return;
    }
    busy = false;
    await save(true);
  } catch (e) {
    fail(e);
  } finally {
    busy = false;
    status();
    delay();
  }
}
$("link").onclick = () => connect(false);
$("create").onclick = () => connect(true);
$("sync").onclick = () => {
  $("stop").hidden = !handle;
  $("dialog").showModal();
};
$("stop").onclick = () => {
  clearTimeout(timer);
  handle = null;
  error = "";
  $("dialog").close();
  status();
};
$("close").onclick = () => $("dialog").close();
$("capable").hidden = !window.showSaveFilePicker || !window.showOpenFilePicker;
$("nocap").hidden = !$("capable").hidden;
let exported = "";
$("export").onclick = () => {
  try {
    let a = document.createElement("a");
    a.href = URL.createObjectURL(build(text));
    a.download = defaultName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    exported = JSON.stringify(text);
    if (!handle) $("status").textContent = t("downloading");
  } catch (e) {
    fail(e);
  }
};
window.onbeforeunload = (e) => {
  let v = JSON.stringify(text);
  if (
    busy ||
    invalid() ||
    ((handle || !durable) &&
      v !== lastSaved &&
      v !== exported &&
      (!same(text, base) || lastSaved !== ""))
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
};
$("clearCache").onclick = () => {
  if (busy || !confirm(t("confirmClear"))) return;
  clearTimeout(timer);
  handle = null;
  try {
    localStorage.removeItem(key);
  } catch {}
  window.onbeforeunload = null;
  location.reload();
};
refreshLanguage();
openRow(cur);
