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
function parse(r, v) {
  if (r.readonly) {
    if (v !== r.rev[0]) throw Error("此段只可对照。");
    return [v];
  }
  if (!v.trim() || /[\x00-\x08\x0b-\x1f\ufffe\uffff]/.test(v))
    throw Error("正文不能为空或包含控制符。");
  let a = v.split(/⟦[^⟦⟧]*⟧/g);
  if (
    a.length !== r.key.length + 1 ||
    a.some((s, j) => /[⟦⟧]/.test(s) || (!r.ids[j].length && s !== "")) ||
    a
      .map((s, j) => s + (j < r.key.length ? "⟦" + r.key[j] + "⟧" : ""))
      .join("") !== v
  )
    throw Error(
      "请保留双括号内的公式、编号和格式边界，缺失时可点击“还原修订稿”。",
    );
  return a;
}
function invalid() {
  for (let j = 0; j < rows.length; j++) {
    try {
      parse(rows[j], text[j]);
    } catch (e) {
      return (
        "第 " + pad(j + 1) + " 处暂停写入。" + e.message + " 点击这里跳转。"
      );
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
      throw Error("段落索引无效。");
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
    throw Error("文字中含有无法写入 Word 的字符。");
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
  $("sync").textContent = handle ? "同步设置" : "开启 Word 同步";
  $("status").textContent = busy
    ? "正在写入…"
    : issue
      ? "等待修正"
      : error
        ? "同步已暂停"
        : handle
          ? dirty
            ? "等待写入…"
            : "已同步至 Word"
          : !durable
            ? "草稿仅在本页"
            : dirty
              ? "本地草稿 · 未同步"
              : "未连接 Word";
  $("tip").className = "tip" + (error ? " warning" : handle ? " sync" : "");
  $("tip").textContent =
    error ||
    (handle
      ? "自动同步已开启　" + handle.name + "　" + stamp
      : "在右栏直接改英文。点击“开启 Word 同步”选择写回文件，或改完后下载完整 Word。" +
        (durable ? " 本机浏览器会记住进度。" : " 关闭页面前请下载。"));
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
        [...rows[j].lab, before[j], text[j]]
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
}
function menu(scroll = false) {
  let n = done.filter(Boolean).length;
  $("progress").max = rows.length;
  $("progress").value = n;
  $("count").textContent = "已看 " + n + " / " + rows.length;
  let last = "",
    box = $("list"),
    y = box.scrollTop;
  box.replaceChildren();
  for (let k of visible()) {
    let [s, t] = rows[k].lab;
    if (s !== last) {
      let h = document.createElement("h4");
      h.textContent = s;
      box.append(h);
      last = s;
    }
    let b = document.createElement("button");
    for (let [tag, v] of [
      ["small", pad(k + 1)],
      ["span", t],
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
  if (!box.children.length) box.textContent = "没有符合条件的段落";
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
    right = text[cur].replace(/⟦(?:格式|边界)⟧/g, "").replace(/[⟦⟧]/g, "");
  $("edit").hidden = compare;
  $("marked").hidden = !compare;
  $("diff").textContent = compare ? "返回编辑" : "标出差异";
  $("diff").setAttribute("aria-pressed", String(compare));
  $("hint").textContent =
    rows[cur].key.length && !compare
      ? "⟦ ⟧ 标出公式、格式或编号。请保留标记，导出时会自动换回对应的 Word 内容。"
      : "";
  if (!compare) {
    $("old").textContent = left || "（新增段落）";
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
    $("hint").textContent = "段落很长，已切换到整段对照。";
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
  $("mark").textContent =
    (changed(cur) ? "● 你已改动　" : "") + (done[cur] ? "✓ 已看" : "待看");
  $("wcB").textContent = words(text[cur]) + " 词";
  $("check").textContent = done[cur] ? "标为待看" : "标为已看";
  $("orig").disabled =
    !rows[cur].restore || text[cur] === join(rows[cur], "restore");
  $("reset").disabled = !changed(cur);
  $("undo").disabled = !hist[cur].length;
  $("go").textContent = done.every((a, j) => a || cur === j)
    ? "完成审阅"
    : "已看，下一处 →";
  $("prev").disabled = cur === 0;
  $("next").disabled = cur === rows.length - 1;
  status();
}
function openRow(j) {
  cur = j;
  let r = rows[j];
  $("where").textContent = r.lab[0] + "　" + pad(j + 1) + " / " + rows.length;
  $("heading").textContent = r.lab[1];
  $("note").textContent = r.lab[2];
  $("old").textContent = before[j].replace(/[⟦⟧]/g, "");
  $("edit").value = text[j];
  $("wcA").textContent = words(before[j]) + " 词";

  $("edit").readOnly = r.readonly;
  document.querySelector("label[for=edit]").textContent = r.readonly
    ? "当前稿 · 只读"
    : "当前稿 · 可编辑";
  menu(true);
  actions();
  differences();
  cache();
  $("main").scrollTop = 0;
  requestAnimationFrame(fit);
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
  $("edit").value = s;
  change(s, history);
  if (compare) differences();
  fit();
}
$("edit").oninput = (e) => {
  let s = e.target.value.replace(/[\r\n\t]+/g, " ");
  if (s !== e.target.value) e.target.value = s;
  change(s);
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
    $("mark").textContent = "✓ " + rows.length + " 处已全部看完";
    if (!handle) $("sync").click();
  }
};
window.addEventListener("resize", fit);

const opts = {
  types: [{ description: "Word 文档", accept: { [type]: [".docx"] } }],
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
  error =
    (e.name === "Error"
      ? e.message
      : "写入未完成，请关闭占用文件的 Word 或 WPS 后重试。") +
    " 你的改动仍在页面里，可下载 Word 副本。";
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
    if ((await digest(old)) !== lastDigest)
      throw Error("文件已被其他程序修改，为保护你的修改已停止同步。");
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
      throw Error("文件校验未通过，已停止同步。");
    lastDigest = expected;
    lastSaved = s;
    stamp =
      "上次保存 " + new Date().toLocaleTimeString("zh-CN", { hour12: false });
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
    if (!/\.docx$/i.test(h.name)) throw Error("请选择 .docx 文件。");
    let file = await h.getFile(),
      sum = await digest(file);
    if (fresh && file.size !== 0)
      throw Error("请选择一个未使用的新文件名，已有文件未覆盖。");
    if (
      !fresh &&
      sum !== data.sha &&
      sum !== lastDigest &&
      sum !== (await digest(build(text)))
    )
      throw Error("所选文件和本页的修订稿版本不一致，已取消关联。");
    if (
      !fresh &&
      sum !== (await digest(build(text))) &&
      (sum !== data.sha || !same(text, base)) &&
      !confirm(
        "将把本页已改动的段落写入 " + h.name + "，并继续自动同步。是否继续？",
      )
    )
      return;
    if ((await h.requestPermission({ mode: "readwrite" })) !== "granted")
      throw Error("未获得写入许可。");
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
$("file").textContent =
  "请选择 " + data.name + "，或上次由本页同步的文件。内容不匹配时会停止写入。";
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
    if (!handle) $("status").textContent = "已发起下载 · 未连接 Word";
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
  if (
    busy ||
    !confirm("清除此页保存在浏览器的改动和进度？已写入 Word 的内容不变。")
  )
    return;
  clearTimeout(timer);
  handle = null;
  try {
    localStorage.removeItem(key);
  } catch {}
  window.onbeforeunload = null;
  location.reload();
};
openRow(cur);
