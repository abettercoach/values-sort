// The card editor (storyboard "the card editor"): one card at a time, printed live by its own press
// on the deck's paper. Tools on the left draw text, boxes, ovals and lines; the panel on the right
// has two tabs, style (the word, the shape, ink, pattern, print, arrange) and layers (order, groups,
// masks). The deck's cards run along the bottom; ‹ › step through them. Every change is kept as it's
// made (the deck screen saves it); undo and redo last while the maker is open.

import * as E from "./make-card-edit.mjs";
import { newPress, applyPress, fontsOf, CARD } from "./make-print.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const r2 = (v) => Math.round(v * 100) / 100;

export const FONTS = ["Fraunces", "Instrument Serif", "DM Serif Display", "Zorzal", "Inter", "Space Grotesk", "Bricolage Grotesque", "Syne", "Sato", "Archivo Black", "Rubik Mono One", "IBM Plex Mono"];
const WEIGHTS = [300, 400, 500, 600, 700, 800, 900];
const PATTERNS = ["lines", "crosshatch", "contour", "stipple", "woodgrain", "weave", "topographic", "fingerprint", "brick", "rings", "rays", "ripple", "spiral", "waves"];
const KIND = { text: "text", rect: "box", ellipse: "oval", triangle: "triangle", line: "line", group: "group", frame: "card" };
const PLAIN = new Set(["Plain card", "Plain cover"]);

const st = {
  hooks: null, // from the deck screen: { deck, mine, targets(), faceOf(t), labelOf(t), cardOf(t), save(t, card), addValue(), close(t) }
  target: null, // "cover" or a value's id
  cur: null, // the card being edited (artwork JSON)
  sel: [], // selected paths
  scope: null, // the group double-clicked into, if any
  tool: "select",
  tab: "style",
  withCard: false, // line up with the card rather than each other
  hidden: new WeakSet(), // objects hidden while editing (not saved)
  history: new Map(), // target → { undo: [], redo: [] }
  pending: null, // the card before a live change (a drag, a slider), until it settles
  sk: null, press: null, art: null, paper: null, placed: null, screens: "", side: 0, k: 1, off: 0,
};

// ---- opening, closing, moving between cards ---------------------------------------------------

/** Opens the editor on one of the deck's cards. */
export async function openEditor(hooks, target) {
  st.hooks = hooks;
  document.body.classList.add("in-editor");
  $("editor").hidden = false;
  await ensurePress();
  go(target);
}
export const editorOpen = () => !$("editor").hidden;

function close() {
  settle();
  $("editor").hidden = true;
  document.body.classList.remove("in-editor");
  const t = st.target;
  st.target = null; st.cur = null; st.sel = [];
  st.hooks.close(t);
}

function go(target) {
  settle();
  st.target = target;
  st.cur = structuredClone(st.hooks.cardOf(target));
  st.sel = []; st.scope = null; st.hidden = new WeakSet();
  if (!st.history.has(target)) st.history.set(target, { undo: [], redo: [] });
  setTool("select");
  show(); renderTop(); renderStrip(); renderPanel();
}
function step(d) {
  const ts = st.hooks.targets(), i = ts.indexOf(st.target);
  const j = Math.min(ts.length - 1, Math.max(0, i + d));
  if (j !== i) go(ts[j]);
}

// ---- the press ----------------------------------------------------------------------------------

/** The editor's own live press, on a sheet that fits the stage, set to the deck's press. */
async function ensurePress() {
  const host = $("e-canvas"), box = $("e-stage").getBoundingClientRect();
  const side = Math.round(Math.max(360, Math.min(780, Math.min(box.width - 120, box.height - 32))));
  if (!st.sk) await new Promise((ok) => new p5((sk) => { sk.setup = () => { sk.createCanvas(side, side, sk.WEBGL); sk.noLoop(); st.sk = sk; ok(); }; }, host));
  else if (st.side !== side) st.sk.resizeCanvas(side, side);
  const p = st.hooks.deck.press;
  if (!st.press || st.side !== side || st.screens !== p.screens.join()) {
    st.art?.remove(); st.press?.remove();
    st.press = newPress(st.sk, p, side);
    st.art = riso.artwork(st.press, { defaultFont: "Space Grotesk" });
    st.screens = p.screens.join();
    const paper = riso.artwork.parse({ schema: "riso-artwork", version: 1, units: "px", items: [{ type: "rect", x: 0, y: 0, w: side, h: side, swatch: "paper", knockout: true }] }).artwork;
    st.paper = st.art.place(paper, { x: 0, y: 0, pinned: true });
    st.placed = null;
  }
  applyPress(st.press, p);
  st.side = side; st.k = (side * 0.86) / CARD; st.off = (side - CARD * st.k) / 2;
  const ov = $("e-over");
  ov.setAttribute("width", side); ov.setAttribute("height", side); ov.setAttribute("viewBox", `0 0 ${side} ${side}`);
  $("e-sheet").style.width = $("e-sheet").style.height = side + "px";
}

/** The card as it prints here: objects hidden while editing are empty groups, so paths still match. */
function viewCard() {
  const hid = (o) => (st.hidden.has(o) ? { type: "group", items: [] } : o.type === "group" ? { ...o, items: (o.items ?? []).map(hid) } : o);
  return { ...st.cur, items: st.cur.items.map((f) => ({ ...f, items: (f.items ?? []).map(hid) })) };
}

let lastGood = null;
/** Prints the card as it is now. A change the press can't print is undone, with a note. */
function show() {
  let art;
  try { art = riso.artwork.parse(viewCard()).artwork; }
  catch (e) {
    status(`That can't print: ${e.message ?? e}`);
    if (lastGood) { st.cur = JSON.parse(lastGood); return show(); }
    return;
  }
  lastGood = JSON.stringify(st.cur);
  fontsOf(st.cur).then(paint);
  if (!st.placed) st.placed = st.art.place(art, { x: st.off, y: st.off, scale: st.k, pinned: true });
  else st.placed.set(art);
  paint();
}
let frame = 0;
function paint() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!st.art || $("editor").hidden) return;
    st.art.draw();
    if (st.art.stats.drawn) st.press.print();
    if (st.art.stats.pending) paint();
    overlay();
  });
}
let statusTimer = 0;
function status(msg) {
  $("e-status").textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => ($("e-status").textContent = ""), 5000);
}

// ---- changes, undo, saving ----------------------------------------------------------------------

/** Makes a change to the card. A live one (a drag, a slider) is one undo step until it settles. */
function edit(fn, live = false) {
  if (st.pending == null) st.pending = JSON.stringify(st.cur);
  fn(st.cur);
  show();
  if (!live) { settle(); renderPanel(); }
}
/** Ends a change: an undo step if anything changed, and the card kept. The panel isn't redrawn: a
 *  field losing focus settles its change, and redrawing then would swallow the click that took it. */
function settle() {
  if (st.pending == null) return;
  const before = st.pending, now = JSON.stringify(st.cur);
  st.pending = null;
  if (before === now) return;
  const h = st.history.get(st.target);
  h.undo.push(before); h.redo = [];
  if (PLAIN.has(st.cur.name)) delete st.cur.name; // edited: it's a designed card now
  keep();
}
function keep() { st.hooks.save(st.target, structuredClone(st.cur)); renderTop(); }
function undo(redo = false) {
  settle();
  const h = st.history.get(st.target), from = redo ? h.redo : h.undo, to = redo ? h.undo : h.redo;
  if (!from.length) return;
  to.push(JSON.stringify(st.cur));
  st.cur = JSON.parse(from.pop());
  st.sel = st.sel.filter((p) => E.at(st.cur, p));
  show(); keep(); renderPanel();
}

// ---- selection ----------------------------------------------------------------------------------

const key = (p) => p.join(".");
const selObjs = () => st.sel.map((p) => E.at(st.cur, p)).filter(Boolean);
function select(paths, add = false) {
  if (add) {
    const keys = new Set(st.sel.map(key));
    for (const p of paths) keys.has(key(p)) ? (st.sel = st.sel.filter((q) => key(q) !== key(p))) : st.sel.push(p);
  } else st.sel = paths;
  renderPanel(); overlay();
}
/** What a click at a hit path picks: the object at the top level, or inside the group you're in. */
function pick(path) {
  if (!path || path.length < 2) return null;
  if (st.scope && path.length > st.scope.length && key(path.slice(0, st.scope.length)) === key(st.scope)) return path.slice(0, st.scope.length + 1);
  return path.slice(0, 2);
}
const hitAt = (x, y) => (st.placed ? st.art.hit(st.placed, x, y) : null);
const inSel = (path) => path && st.sel.some((p) => key(path.slice(0, p.length)) === key(p));

// ---- the overlay: selection, hover, handles, guides --------------------------------------------

let hover = null, guides = [], drawBox = null;
function corners(path) {
  try { return st.art.bounds(st.placed, path).corners; } catch { return null; }
}
function overlay() {
  const ov = $("e-over");
  ov.replaceChildren();
  if (!st.placed) return;
  const poly = (cs, cls) => ov.append(svg("polygon", { points: cs.map((c) => `${c[0] ?? c.x},${c[1] ?? c.y}`).join(" "), class: cls }));
  if (st.scope) { const cs = corners(st.scope); if (cs) poly(cs, "scope"); }
  if (hover && !inSel(hover)) { const cs = corners(hover); if (cs) poly(cs, "hover"); }
  for (const p of st.sel) { const cs = corners(p); if (cs) poly(cs, "sel"); }
  for (const h of handles()) ov.append(svg("rect", { x: h.x - 5, y: h.y - 5, width: 10, height: 10, class: "handle", "data-h": h.id }));
  for (const g of guides) ov.append(svg("line", { ...g, class: "guide" }));
  if (drawBox) ov.append(svg("rect", { ...drawBox, class: "drawing" }));
}
const toPx = (u) => st.off + u * st.k, toUnit = (px) => (px - st.off) / st.k;
/** Resize handles on one selected box, oval, triangle or text; a line's two ends. */
function handles() {
  if (st.sel.length !== 1 || st.tool !== "select") return [];
  const o = E.at(st.cur, st.sel[0]);
  if (!o || st.sel[0].length > 2 && !st.scope) return [];
  if (o.type === "line" && o.points.length === 4) return [0, 1].map((i) => ({ id: "p" + i, x: toPx(o.points[i * 2]), y: toPx(o.points[i * 2 + 1]) }));
  if (!["rect", "ellipse", "triangle", "text"].includes(o.type)) return [];
  const cs = corners(st.sel[0]);
  return cs ? cs.map((c, i) => ({ id: "c" + i, x: c[0] ?? c.x, y: c[1] ?? c.y })) : [];
}

// ---- pointer: select, move, resize, draw --------------------------------------------------------

let drag = null;
function local(e) { const r = $("e-over").getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

function down(e) {
  if (e.button !== 0) return;
  const p = local(e);
  $("e-over").setPointerCapture(e.pointerId);
  if (st.tool !== "select") { drag = { kind: "draw", x0: p.x, y0: p.y, x: p.x, y: p.y }; return; }
  const h = e.target.dataset?.h;
  if (h) { drag = startResize(h, p); return; }
  const r = hitAt(p.x, p.y), path = pick(r?.path);
  if (!path) { if (!e.shiftKey) { st.scope = null; select([]); } drag = null; return; }
  if (e.shiftKey) { select([path], true); drag = null; return; }
  if (!inSel(r.path)) select([path]);
  drag = { kind: "move", x0: p.x, y0: p.y, applied: { x: 0, y: 0 }, box: E.union(selObjs().map(E.boxOf).filter(Boolean)), targets: snapTargets() };
}
function move(e) {
  const p = local(e);
  if (!drag) {
    if (st.tool === "select") { const r = hitAt(p.x, p.y), np = pick(r?.path); if (key(np ?? []) !== key(hover ?? [])) { hover = np; overlay(); } }
    return;
  }
  if (drag.kind === "draw") { drag.x = p.x; drag.y = p.y; drawBox = rectOf(drag); overlay(); return; }
  if (drag.kind === "move") {
    let dx = (p.x - drag.x0) / st.k, dy = (p.y - drag.y0) / st.k;
    guides = [];
    if (!e.altKey) ({ dx, dy } = snap(drag.box, dx, dy, drag.targets));
    const ddx = dx - drag.applied.x, ddy = dy - drag.applied.y;
    drag.applied = { x: dx, y: dy };
    edit(() => selObjs().forEach((o) => E.moveBy(o, ddx, ddy)), true);
    return;
  }
  if (drag.kind === "resize") resizeTo(drag, p, e.shiftKey);
}
function up(e) {
  if (drag?.kind === "draw") { const d = drag; drag = null; drawBox = null; create(d); return; }
  drag = null; guides = [];
  settle(); overlay();
}
function dbl(e) {
  const p = local(e), r = hitAt(p.x, p.y);
  if (!r) return;
  const path = pick(r.path), o = path && E.at(st.cur, path);
  if (o?.type === "group" && r.path.length > path.length) { st.scope = path; select([r.path.slice(0, path.length + 1)]); return; }
  if (o?.type === "text") { setTab("style"); const t = $("e-panel").querySelector("textarea"); t?.focus(); t?.select(); }
}

/** Things a move snaps to: the card's edges and middle, and the other objects beside it. */
function snapTargets() {
  const xs = [0, CARD / 2, CARD], ys = [0, CARD / 2, CARD];
  const selKeys = new Set(st.sel.map(key)), parent = st.sel[0]?.slice(0, -1) ?? [0];
  const list = E.at(st.cur, parent)?.items ?? [];
  list.forEach((o, i) => {
    if (selKeys.has(key([...parent, i])) || st.hidden.has(o)) return;
    const b = E.boxOf(o);
    if (!b) return;
    xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h / 2, b.y + b.h);
  });
  return { xs, ys };
}
function snap(b, dx, dy, t) {
  const tol = 6 / st.k;
  const best = (edges, lines) => {
    let d = null;
    for (const e of edges) for (const l of lines) if (Math.abs(l - e) < tol && (d == null || Math.abs(l - e) < Math.abs(d.v))) d = { v: l - e, at: l };
    return d;
  };
  const sx = best([b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx], t.xs);
  const sy = best([b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy], t.ys);
  if (sx) { dx += sx.v; guides.push({ x1: toPx(sx.at), x2: toPx(sx.at), y1: 0, y2: st.side }); }
  if (sy) { dy += sy.v; guides.push({ y1: toPx(sy.at), y2: toPx(sy.at), x1: 0, x2: st.side }); }
  return { dx, dy };
}

function startResize(h, p) {
  const o = E.at(st.cur, st.sel[0]);
  if (h[0] === "p") return { kind: "resize", end: +h[1], o };
  const cs = corners(st.sel[0]).map((c) => ({ x: toUnit(c[0] ?? c.x), y: toUnit(c[1] ?? c.y) }));
  const i = +h[1];
  return { kind: "resize", o, fixed: cs[(i + 2) % 4], ratio: o.w / o.h || 1 };
}
function resizeTo(d, p, keepRatio) {
  const u = { x: toUnit(p.x), y: toUnit(p.y) };
  if (d.end != null) { edit(() => { d.o.points[d.end * 2] = r2(u.x); d.o.points[d.end * 2 + 1] = r2(u.y); }, true); return; }
  const a = ((d.o.rotate ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const vx = u.x - d.fixed.x, vy = u.y - d.fixed.y;
  let lx = vx * c + vy * s, ly = -vx * s + vy * c; // the drag in the object's own axes
  if (keepRatio) { const w = Math.max(Math.abs(lx), Math.abs(ly) * d.ratio); lx = Math.sign(lx || 1) * w; ly = Math.sign(ly || 1) * (w / d.ratio); }
  const w = Math.max(4, Math.abs(lx)), h = Math.max(4, Math.abs(ly));
  const cx = d.fixed.x + (lx * c - ly * s) / 2, cy = d.fixed.y + (lx * s + ly * c) / 2;
  edit(() => Object.assign(d.o, { x: r2(cx - w / 2), y: r2(cy - h / 2), w: r2(w), h: r2(h) }), true);
}

function rectOf(d) { return { x: Math.min(d.x0, d.x), y: Math.min(d.y0, d.y), width: Math.abs(d.x - d.x0), height: Math.abs(d.y - d.y0) }; }
/** Draws a new object where the pointer went: a click makes one of a usual size. */
function create(d) {
  const tool = st.tool, small = Math.abs(d.x - d.x0) < 6 && Math.abs(d.y - d.y0) < 6;
  const x0 = toUnit(d.x0), y0 = toUnit(d.y0), x1 = toUnit(d.x), y1 = toUnit(d.y);
  const def = { text: [220, 60], rect: [120, 120], ellipse: [120, 120] }[tool];
  let o;
  if (tool === "line") o = { type: "line", points: small ? [x0, y0, x0 + 160, y0].map(r2) : [x0, y0, x1, y1].map(r2), weight: 3, inks: { 0: 1 } };
  else {
    const b = small ? { x: x0, y: y0, w: def[0], h: def[1] } : { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
    for (const k in b) b[k] = r2(b[k]);
    o = tool === "text" ? { type: "text", ...b, text: "text", font: "Fraunces", weight: 600, size: 32, inks: { 0: 1 } } : { type: tool, ...b, inks: { 0: 1 } };
  }
  let path;
  edit((c) => { path = E.add(c, o); });
  st.scope = null;
  setTool("select");
  select([path]);
  if (tool === "text") { const t = $("e-panel").querySelector("textarea"); t?.focus(); t?.select(); }
}

function setTool(t) {
  st.tool = t;
  for (const b of document.querySelectorAll("#e-rail [data-tool]")) b.classList.toggle("on", b.dataset.tool === t);
  $("e-over").classList.toggle("drawing", t !== "select");
  overlay();
}

// ---- the top bar and the strip ------------------------------------------------------------------

function renderTop() {
  const ts = st.hooks.targets(), i = ts.indexOf(st.target);
  $("e-name").textContent = st.hooks.labelOf(st.target);
  $("e-count").textContent = `${i + 1} of ${ts.length}`;
  $("e-prev").disabled = i <= 0; $("e-next").disabled = i >= ts.length - 1;
  const h = st.history.get(st.target);
  $("e-undo").disabled = !h?.undo.length; $("e-redo").disabled = !h?.redo.length;
}
function renderStrip() {
  const row = $("e-cards");
  row.replaceChildren(...st.hooks.targets().map((t) => {
    const b = el("button", "ecard" + (t === st.target ? " on" : ""));
    b.title = st.hooks.labelOf(t);
    const face = st.hooks.faceOf(t);
    if (face) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const k = face.width / (150 + 12); // the still has 6px of bleed around a 150px card
      c.getContext("2d").drawImage(face, 6 * k, 6 * k, 150 * k, 150 * k, 0, 0, 128, 128);
      b.append(c);
    } else b.append(el("span", null, st.hooks.labelOf(t)));
    b.onclick = () => go(t);
    return b;
  }));
  const add = el("button", "ecard add");
  add.innerHTML = "<b>+</b><span>new value</span>";
  add.onclick = () => { const id = st.hooks.addValue(); if (id) { go(id); renderStrip(); } };
  row.append(add);
  row.querySelector(".on")?.scrollIntoView({ inline: "nearest", block: "nearest" });
}

// ---- the panel ----------------------------------------------------------------------------------

function setTab(t) {
  st.tab = t;
  for (const b of document.querySelectorAll("#e-tabs button")) b.classList.toggle("on", b.dataset.tab === t);
  renderPanel();
}
function renderPanel() {
  const box = $("e-panel");
  if (box.contains(document.activeElement) && document.activeElement.matches("textarea, input[type=number]") && st.pending != null) return; // mid-typing: leave the fields be
  box.replaceChildren(...(st.tab === "layers" ? layersTab() : styleTab()));
  renderTop();
}

const section = (title, ...kids) => { const s = el("section"); s.append(el("div", "caps", title), ...kids.flat().filter(Boolean)); return s; };
/** A slider with its number. get() reads the first object; set(o, v) changes each. */
function slider(label, min, max, stepv, get, set, objs) {
  const row = el("label", "eslider"), range = el("input"), num = el("input");
  range.type = "range"; num.type = "number";
  for (const i of [range, num]) Object.assign(i, { min, max, step: stepv });
  const v = get(objs[0]);
  range.value = num.value = r2(v);
  // The number can go past the slider's ends; the press refuses what it can't print.
  const apply = (val, live) => { const n = +val; if (val === "" || !Number.isFinite(n)) return; edit(() => objs.forEach((o) => set(o, n)), live); };
  range.oninput = () => { num.value = range.value; apply(range.value, true); };
  range.onchange = () => settle();
  num.oninput = () => { range.value = num.value; apply(num.value, true); };
  num.onchange = () => settle();
  row.append(el("span", null, label), range, num);
  return row;
}
function chips(label, options, current, onpick) {
  const row = el("div", "echips");
  if (label) row.append(el("span", null, label));
  for (const [v, text] of options) {
    const b = el("button", v === current ? "on" : "", text);
    b.onclick = () => onpick(v);
    row.append(b);
  }
  return row;
}
function toggle(label, on, set) {
  const row = el("label", "etoggle"), i = el("input");
  i.type = "checkbox"; i.checked = !!on;
  i.onchange = () => set(i.checked);
  row.append(i, el("span", null, label));
  return row;
}
function dropdown(label, options, current, set) {
  const row = el("label", "eselect"), s = el("select");
  for (const [v, text] of options) s.append(new Option(text, v, false, String(v) === String(current)));
  s.onchange = () => set(s.value);
  row.append(el("span", null, label), s);
  return row;
}
const setOrDrop = (o, k, v, dflt) => { if (v === dflt || v == null) delete o[k]; else o[k] = v; };
const all = (objs, fn) => edit(() => objs.forEach(fn));

function styleTab() {
  const objs = selObjs();
  if (!objs.length) return cardSection();
  const out = [];
  const texts = objs.filter((o) => o.type === "text"), shapes = objs.filter((o) => ["rect", "ellipse", "triangle"].includes(o.type));
  const lines = objs.filter((o) => o.type === "line"), inked = objs.filter((o) => o.type !== "group");
  if (texts.length) out.push(wordSection(texts));
  if (shapes.length) {
    out.push(section("shape",
      shapes.some((o) => o.type === "rect") && slider("corners", 0, 180, 1, (o) => o.corner ?? 0, (o, v) => setOrDrop(o, "corner", v, 0), shapes.filter((o) => o.type === "rect")),
      slider("outline only", 0, 30, 0.5, (o) => o.stroke ?? 0, (o, v) => setOrDrop(o, "stroke", v, 0), shapes)));
  }
  if (lines.length) out.push(section("line", slider("weight", 0.5, 40, 0.5, (o) => o.weight ?? 1, (o, v) => (o.weight = v), lines)));
  if (inked.length) out.push(inkSection(inked), patternSection(inked));
  out.push(printSection(objs, inked));
  out.push(arrangeSection(objs));
  if (objs.some((o) => o.type === "group") && !inked.length) out.splice(0, 0, el("p", "hint", "A group: double-click it to change what's in it."));
  return out;
}

function cardSection() {
  const f = st.cur.items[0], fo = [f];
  return [
    el("p", "hint", "Pick something on the card, or draw with the tools on the left. Double-click a group to go inside it."),
    section("card",
      slider("edge line", 0, 8, 0.25, (o) => o.border?.width ?? 0, (o, v) => { if (!v) delete o.border; else o.border = { swatch: o.border?.swatch ?? inkSwatch(), ...o.border, width: v }; }, fo),
      slider("corners", 0, 40, 1, (o) => o.corner ?? 0, (o, v) => setOrDrop(o, "corner", v, 0), fo)),
  ];
}
/** A swatch for the card's edge line: the first ink. */
function inkSwatch() {
  st.cur.swatches ??= {};
  if (!st.cur.swatches.ink) st.cur.swatches.ink = { inks: { 0: 1 } };
  return "ink";
}

function wordSection(texts) {
  const t = texts[0], out = [];
  if (texts.length === 1) {
    const area = el("textarea");
    area.value = t.text; area.rows = Math.min(4, (t.text.match(/\n/g)?.length ?? 0) + 1);
    area.oninput = () => edit(() => (t.text = area.value), true);
    area.onchange = () => settle();
    out.push(area);
  }
  out.push(
    dropdown("font", FONTS.map((f) => [f, f]), t.font ?? "Space Grotesk", (v) => all(texts, (o) => (o.font = v))),
    dropdown("weight", WEIGHTS.map((w) => [w, String(w)]), t.weight ?? 400, (v) => all(texts, (o) => setOrDrop(o, "weight", +v, 400))),
    el("div", "erow"),
  );
  out[out.length - 1].append(
    toggle("italic", t.italic, (v) => all(texts, (o) => setOrDrop(o, "italic", v || null))),
    toggle("capitals", t.caps, (v) => all(texts, (o) => setOrDrop(o, "caps", v || null))));
  out.push(
    slider("size", 6, 400, 0.5, (o) => o.size ?? 16, (o, v) => (o.size = v), texts),
    chips("align", [["left", "left"], ["center", "center"], ["right", "right"]], t.align ?? "left", (v) => all(texts, (o) => setOrDrop(o, "align", v, "left"))),
    chips("", [["top", "top"], ["middle", "middle"], ["bottom", "bottom"]], t.verticalAlign ?? "top", (v) => all(texts, (o) => setOrDrop(o, "verticalAlign", v, "top"))),
    slider("letter spacing", -20, 80, 0.5, (o) => o.tracking ?? 0, (o, v) => setOrDrop(o, "tracking", v, 0), texts),
    slider("line spacing", 0.5, 3, 0.05, (o) => o.leading ?? 1.25, (o, v) => setOrDrop(o, "leading", v, 1.25), texts),
    slider("stretch across", 0.1, 4, 0.01, (o) => o.stretch?.[0] ?? 1, (o, v) => stretch(o, 0, v), texts),
    slider("stretch down", 0.1, 4, 0.01, (o) => o.stretch?.[1] ?? 1, (o, v) => stretch(o, 1, v), texts),
    slider("outline only", 0, 12, 0.25, (o) => o.outline ?? 0, (o, v) => setOrDrop(o, "outline", v, 0), texts),
    slider("inset", 0, 80, 1, (o) => o.inset ?? 0, (o, v) => setOrDrop(o, "inset", v, 0), texts));
  return section(texts.length === 1 ? "text" : `text · ${texts.length}`, out);
}
function stretch(o, i, v) {
  const s = [...(o.stretch ?? [1, 1])];
  s[i] = v;
  if (s[0] === 1 && s[1] === 1) delete o.stretch; else o.stretch = s;
}

/** An object's inks, a swatch read through: { drum: amount or {from, to, …} }, or "paper". */
function inksOf(o) {
  if (o.swatch === "paper") return "paper";
  if (o.swatch) return st.cur.swatches?.[o.swatch]?.inks ?? {};
  return o.inks ?? {};
}
const amountOf = (v) => (typeof v === "object" ? Math.max(v.from, v.to) : v ?? 0);
function fadeOf(inks) {
  const g = Object.values(inks).find((v) => typeof v === "object");
  return g ? { to: g.from ? g.to / g.from : 0, angle: g.angle ?? 0, radial: !!g.radial } : null;
}
/** Sets an object's inks from amounts per drum and one fade for them all. */
function setInks(o, amounts, fade) {
  const out = {};
  for (const [d, a] of Object.entries(amounts)) {
    if (!(a > 0)) continue;
    out[d] = fade ? { from: r2(a), to: r2(a * fade.to), ...(fade.radial ? { radial: true } : { angle: fade.angle }) } : r2(a);
  }
  delete o.swatch;
  o.inks = out;
}
function inkSection(objs) {
  const o = objs[0], inks = inksOf(o), paper = inks === "paper";
  const amounts = paper ? {} : Object.fromEntries(Object.entries(inks).map(([d, v]) => [d, amountOf(v)]));
  const fade = paper ? null : fadeOf(inks);
  const p = st.hooks.deck.press, out = [];
  out.push(chips("", [["inks", "inks"], ["paper", "paper"]], paper ? "paper" : "inks", (v) => {
    if (v === "paper") all(objs, (x) => { delete x.inks; x.swatch = "paper"; });
    else all(objs, (x) => setInks(x, { 0: 1 }, null));
  }));
  if (paper) { out.push(el("p", "hint", "Paper: it prints as the bare paper, over what's under it when it knocks out.")); return section("ink", out); }
  p.inks.forEach((ink, d) => {
    const row = el("div", "edrum"), dot = el("span", "dot");
    dot.style.background = riso.inks[ink]?.hex ?? "#000";
    row.append(dot, el("span", "pass", `${d + 1}`));
    const s = slider(riso.inks[ink]?.name ?? ink, 0, 1, 0.01, () => amounts[d] ?? 0, (x, v) => {
      const cur = inksOf(x), am = cur === "paper" ? {} : Object.fromEntries(Object.entries(cur).map(([k, w]) => [k, amountOf(w)]));
      am[d] = v;
      setInks(x, am, cur === "paper" ? null : fadeOf(cur));
    }, objs);
    row.append(s);
    out.push(row);
  });
  out.push(toggle("fade", !!fade, (v) => all(objs, (x) => { const cur = inksOf(x); if (cur === "paper") return; const am = Object.fromEntries(Object.entries(cur).map(([k, w]) => [k, amountOf(w)])); setInks(x, am, v ? { to: 0, angle: 90, radial: false } : null); })));
  if (fade) {
    const refade = (patch) => (x) => { const cur = inksOf(x); if (cur === "paper") return; const am = Object.fromEntries(Object.entries(cur).map(([k, w]) => [k, amountOf(w)])); setInks(x, am, { ...(fadeOf(cur) ?? { to: 0, angle: 90, radial: false }), ...patch(x) }); };
    out.push(
      slider("fades to", 0, 1, 0.01, () => fade.to, (x, v) => refade(() => ({ to: v }))(x), objs),
      chips("", [["line", "across"], ["radial", "from the middle"]], fade.radial ? "radial" : "line", (v) => all(objs, refade(() => ({ radial: v === "radial" })))));
    if (!fade.radial) out.push(slider("direction", 0, 360, 1, () => fade.angle, (x, v) => refade(() => ({ angle: v }))(x), objs));
  }
  return section("ink", out);
}
function patternSection(objs) {
  const o = objs[0], pat = o.pattern;
  const out = [dropdown("pattern", [["", "none: solid"], ...PATTERNS.map((k) => [k, k])], pat?.kind ?? "", (v) => all(objs, (x) => {
    if (!v) delete x.pattern; else x.pattern = { ...(x.pattern ?? {}), kind: v };
  }))];
  if (pat) {
    const P = (k, d) => (x) => x.pattern?.[k] ?? d;
    const S = (k) => (x, v) => { x.pattern ??= { kind: pat.kind }; x.pattern[k] = v; };
    out.push(
      slider("angle", 0, 180, 1, P("angle", 45), S("angle"), objs),
      slider("spacing", 2, 40, 0.5, P("spacing", 8), S("spacing"), objs),
      slider("line weight", 0.02, 1, 0.01, P("weight", 0.4), S("weight"), objs),
      slider("strands", 0, 1, 0.01, P("strands", 1), S("strands"), objs),
      slider("gaps", 0, 1, 0.01, P("gaps", 0), S("gaps"), objs));
  }
  return section("pattern", out);
}
function printSection(objs, inked) {
  const o = objs[0], out = [];
  if (inked.length) {
    out.push(
      chips("inks", [["cover", "cover"], ["add", "add"], ["invert", "invert"]], o.mode ?? "cover", (v) => all(inked, (x) => setOrDrop(x, "mode", v, "cover"))),
      toggle("knock out what's under it", o.knockout, (v) => all(inked, (x) => setOrDrop(x, "knockout", v || null))),
      slider("overlap", -8, 8, 0.05, (x) => x.overlap ?? 0, (x, v) => setOrDrop(x, "overlap", v, 0), inked));
  }
  out.push(slider("turn", -180, 180, 0.1, (x) => x.rotate ?? 0, (x, v) => setOrDrop(x, "rotate", v, 0), objs.filter((x) => x.type !== "line")));
  return section("print", out);
}
function arrangeSection(objs) {
  const n = st.sel.length, out = [];
  const sameList = new Set(st.sel.map((p) => p.slice(0, -1).join("."))).size === 1;
  const lineup = el("div", "eicons");
  for (const [how, glyph, label] of [["left", "⇤", "line up left"], ["center", "⇹", "line up centers"], ["right", "⇥", "line up right"], ["top", "⤒", "line up tops"], ["middle", "⇕", "line up middles"], ["bottom", "⤓", "line up bottoms"]]) {
    const b = el("button", null, glyph); b.title = b.ariaLabel = label;
    b.onclick = () => edit((c) => E.align(c, st.sel, how, st.withCard));
    lineup.append(b);
  }
  out.push(el("div", "sub", n > 1 ? "line up" : "line up with the card"), lineup);
  if (n > 1) out.push(toggle("with the card", st.withCard, (v) => { st.withCard = v; }));
  if (n > 2) out.push(el("div", "sub", "spread out"), chips("", [["x", "across"], ["y", "down"]], null, (v) => edit((c) => E.spread(c, st.sel, v === "x"))));
  out.push(el("div", "sub", "order"), chips("", [["toBack", "to back"], ["back", "back"], ["front", "front"], ["toFront", "to front"]], null, (v) => order(v)));
  const g = n === 1 && objs[0].type === "group";
  if ((n > 1 && sameList) || g) out.push(chips("", g ? [["ungroup", "ungroup"]] : [["group", "group"]], null, (v) => (v === "group" ? doGroup() : doUngroup())));
  return section("arrange", out);
}
function order(where) { let paths; edit((c) => { paths = E.reorder(c, st.sel, where); }); select(paths); }
function doGroup() { if (st.sel.length < 2) return; let p; edit((c) => { p = E.group(c, st.sel); }); if (p) select([p]); }
function doUngroup() { if (st.sel.length !== 1) return; let ps; edit((c) => { ps = E.ungroup(c, st.sel[0]); }); select(ps); }

function layersTab() {
  const list = el("div", "elayers");
  const selKeys = new Set(st.sel.map(key));
  for (const { path, o, depth } of E.layers(st.cur)) {
    const row = el("div", "elayer" + (selKeys.has(key(path)) ? " on" : "") + (st.hidden.has(o) ? " off" : ""));
    row.style.paddingLeft = 8 + depth * 18 + "px";
    const eye = el("button", "eye", st.hidden.has(o) ? "○" : "●");
    eye.title = eye.ariaLabel = st.hidden.has(o) ? "show while editing" : "hide while editing";
    eye.onclick = (e) => { e.stopPropagation(); st.hidden.has(o) ? st.hidden.delete(o) : st.hidden.add(o); show(); renderPanel(); };
    const name = el("span", "lname", labelOf(o));
    row.append(eye, name);
    const parent = E.at(st.cur, path.slice(0, -1));
    if (E.MASKABLE.has(o.type) && parent?.type === "group") {
      const m = el("button", "mask", "◐");
      m.title = m.ariaLabel = "make this the group's mask";
      m.onclick = (e) => { e.stopPropagation(); edit((c) => E.makeMask(c, path)); select([path.slice(0, -1)]); };
      row.append(m);
    }
    row.onclick = (e) => {
      st.scope = path.length > 2 ? path.slice(0, -1) : null;
      select([path], e.shiftKey);
    };
    list.append(row);
    if (o.type === "group") (o.mask ?? []).forEach((m, k) => {
      const mr = el("div", "elayer maskrow");
      mr.style.paddingLeft = 8 + (depth + 1) * 18 + "px";
      const b = el("button", "mask on", "◐");
      b.title = b.ariaLabel = "stop masking: back to a shape";
      b.onclick = () => edit((c) => E.unmask(c, path, k));
      mr.append(el("span", "eye"), el("span", "lname", `mask · ${KIND[m.type]}`), b);
      list.append(mr);
    });
  }
  const tools = el("div", "erow");
  const gb = el("button", "t", "group"), ub = el("button", "t", "ungroup");
  gb.onclick = doGroup; ub.onclick = doUngroup;
  gb.disabled = st.sel.length < 2; ub.disabled = !(st.sel.length === 1 && E.at(st.cur, st.sel[0])?.type === "group");
  tools.append(gb, ub);
  return [el("p", "hint", "Top of the list prints on top. ◐ on a box, oval or triangle in a group makes it the group's mask: only what's inside it prints. Hiding is only while you edit."), list, tools];
}
function labelOf(o) {
  if (o.name) return o.name;
  if (o.type === "text") return `“${o.text.replace(/\s+/g, " ").slice(0, 28)}”`;
  return KIND[o.type] ?? o.type;
}

// ---- keys ---------------------------------------------------------------------------------------

function keydown(e) {
  if (!editorOpen() || !document.body.classList.contains("in-editor") || document.querySelector(".popup:not([hidden])")) return;
  const typing = e.target.closest?.("input, textarea, select");
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === "Escape") {
    if (typing) { e.target.blur(); return; }
    if (st.tool !== "select") setTool("select");
    else if (st.scope) { st.sel = [st.scope]; st.scope = st.sel[0].length > 2 ? st.sel[0].slice(0, -1) : null; renderPanel(); overlay(); }
    else if (st.sel.length) select([]);
    else close();
    e.preventDefault(); return;
  }
  if (typing) return;
  if (mod && e.key.toLowerCase() === "z") { undo(e.shiftKey); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "y") { undo(true); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "g") { e.shiftKey ? doUngroup() : doGroup(); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "d" && st.sel.length) { duplicate(); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "a") { const list = E.at(st.cur, st.scope ?? [0])?.items ?? []; select(list.map((_, i) => [...(st.scope ?? [0]), i])); e.preventDefault(); return; }
  if (mod && (e.key === "]" || e.key === "[")) { order(e.key === "]" ? (e.shiftKey ? "toFront" : "front") : e.shiftKey ? "toBack" : "back"); e.preventDefault(); return; }
  if ((e.key === "Delete" || e.key === "Backspace") && st.sel.length) { edit((c) => E.remove(c, st.sel)); select([]); e.preventDefault(); return; }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key] && st.sel.length) {
    const [dx, dy] = arrows[e.key].map((v) => v * (e.shiftKey ? 10 : 1));
    edit(() => selObjs().forEach((o) => E.moveBy(o, dx, dy)));
    e.preventDefault(); return;
  }
  if (arrows[e.key] && !st.sel.length && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { step(e.key === "ArrowLeft" ? -1 : 1); e.preventDefault(); return; }
  if (!mod) {
    const tool = { v: "select", t: "text", b: "rect", o: "ellipse", l: "line" }[e.key.toLowerCase()];
    if (tool) { setTool(tool); e.preventDefault(); }
  }
}
function duplicate() {
  const objs = selObjs().map((o) => structuredClone(o));
  let paths = [];
  edit((c) => { paths = objs.map((o) => { E.moveBy(o, 10, 10); return E.add(c, o); }); });
  st.scope = null;
  select(paths);
}

// ---- wiring -------------------------------------------------------------------------------------

export function wireEditor() {
  const ov = $("e-over");
  ov.addEventListener("pointerdown", down);
  ov.addEventListener("pointermove", move);
  ov.addEventListener("pointerup", up);
  ov.addEventListener("pointercancel", up);
  ov.addEventListener("pointerleave", () => { if (!drag && hover) { hover = null; overlay(); } });
  ov.addEventListener("dblclick", dbl);
  addEventListener("keydown", keydown);
  $("e-back").onclick = (e) => { e.preventDefault(); close(); };
  $("e-prev").onclick = () => step(-1);
  $("e-next").onclick = () => step(1);
  $("e-undo").onclick = () => undo(false);
  $("e-redo").onclick = () => undo(true);
  for (const b of document.querySelectorAll("#e-rail [data-tool]")) b.onclick = () => setTool(b.dataset.tool);
  for (const b of document.querySelectorAll("#e-tabs button")) b.onclick = () => setTab(b.dataset.tab);
}
