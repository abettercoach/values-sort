// The card editor (storyboard "the card editor"): one card at a time, printed live by its own press
// on the deck's paper. Tools on the left draw text, boxes, ovals and lines; the panel on the right
// has two tabs, style (the word, the shape, ink, pattern, print, arrange) and layers (order, groups,
// masks). The deck's cards run along the bottom; ‹ › step through them. Every change is kept as it's
// made (the deck screen saves it); undo and redo last while the maker is open.

import * as E from "./make-card-edit.mjs";
import * as C from "./make-card-controls.mjs";
import { newPress, applyPress, fontsOf, CARD } from "./make-print.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const r2 = (v) => Math.round(v * 100) / 100;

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

const viewCard = () => E.viewCard(st.cur, (o) => st.hidden.has(o));
/** Why the press can't print the card as it is, or null. */
function problem() {
  const r = riso.artwork.parse(viewCard());
  return r.artwork ? null : r.errors.map((e) => e.message).join("; ");
}

/** Prints the card as it is now (it's been checked: see edit()). */
function show() {
  const r = riso.artwork.parse(viewCard());
  if (!r.artwork) { status(`This card can't print: ${r.errors[0]?.message}`); return; }
  fontsOf(st.cur).then(paint);
  if (!st.placed) st.placed = st.art.place(r.artwork, { x: st.off, y: st.off, scale: st.k, pinned: true });
  else st.placed.set(r.artwork);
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

/** Makes a change to the card. A live one (a drag, a slider) is one undo step until it settles.
 *  A change the press can't print is refused: the card goes back to how it was, with a note.
 *  Returns whether the change was made. */
function edit(fn, live = false) {
  const before = JSON.stringify(st.cur);
  if (st.pending == null) st.pending = before;
  fn(st.cur);
  const why = problem();
  if (why) {
    st.cur = JSON.parse(before);
    st.sel = st.sel.filter((p) => E.at(st.cur, p));
    status(`That change can't print, so it's undone: ${why}`);
    show(); renderPanel(); overlay();
    return false;
  }
  show();
  if (!live) { settle(); renderPanel(); }
  return true;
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
  paths = (paths ?? []).filter((p) => p && E.at(st.cur, p));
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
  if (h) { drag = startResize(h); return; }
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

// A drag keeps the object's path, not the object: a refused change swaps the card for a copy.
function startResize(h) {
  const path = st.sel[0], o = E.at(st.cur, path);
  if (h[0] === "p") return { kind: "resize", path, end: +h[1] };
  const cs = corners(path).map((c) => ({ x: toUnit(c[0] ?? c.x), y: toUnit(c[1] ?? c.y) }));
  return { kind: "resize", path, fixed: cs[(+h[1] + 2) % 4], o0: { w: o.w, h: o.h } };
}
function resizeTo(d, p, keepRatio) {
  const u = { x: r2(toUnit(p.x)), y: r2(toUnit(p.y)) };
  edit(() => {
    const o = E.at(st.cur, d.path);
    if (!o) return;
    if (d.end != null) { o.points[d.end * 2] = u.x; o.points[d.end * 2 + 1] = u.y; }
    else E.resize(o, d.fixed, u, keepRatio);
  }, true);
}

function rectOf(d) { return { x: Math.min(d.x0, d.x), y: Math.min(d.y0, d.y), width: Math.abs(d.x - d.x0), height: Math.abs(d.y - d.y0) }; }
/** Draws a new object where the pointer went: a click makes one of a usual size. */
function create(d) {
  const tool = st.tool, o = E.newObject(tool, toUnit(d.x0), toUnit(d.y0), toUnit(d.x), toUnit(d.y));
  let path = null;
  edit((c) => { path = E.add(c, o); });
  st.scope = null;
  setTool("select");
  if (!path) return;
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
const ctxNow = () => ({ card: st.cur, drums: st.hooks.deck.press.inks.length });
/** Sets a control on the selection (each object it applies to), by path: never a stale object. */
const setOn = (c, paths, v, live) => edit(() => C.setControl(c, paths.map((p) => E.at(st.cur, p)).filter(Boolean), v, ctxNow()), live);

/** One control, for the objects at `paths`. */
function control(c, paths) {
  const cx = ctxNow(), first = paths.map((p) => E.at(st.cur, p)).find((o) => o && c.applies(o, cx));
  const v = c.get(first, cx);
  if (c.kind === "text") {
    const area = el("textarea");
    area.value = v; area.rows = Math.min(4, (v.match(/\n/g)?.length ?? 0) + 1); area.maxLength = C.TEXT_MAX;
    area.oninput = () => setOn(c, paths, area.value, true);
    area.onchange = () => settle();
    return area;
  }
  if (c.kind === "toggle") {
    const row = el("label", "etoggle"), i = el("input");
    i.type = "checkbox"; i.checked = !!v;
    i.onchange = () => setOn(c, paths, i.checked);
    row.append(i, el("span", null, c.label));
    return row;
  }
  if (c.kind === "choice" && c.options.length > 4) {
    const row = el("label", "eselect"), sel = el("select");
    for (const [x, text] of c.options) sel.append(new Option(text, x, false, String(x) === String(v)));
    sel.onchange = () => setOn(c, paths, sel.value);
    row.append(el("span", null, c.label), sel);
    return row;
  }
  if (c.kind === "choice") {
    const row = el("div", "echips");
    if (c.label) row.append(el("span", null, c.label));
    for (const [x, text] of c.options) {
      const b = el("button", String(x) === String(v) ? "on" : "", text);
      b.onclick = () => setOn(c, paths, x);
      row.append(b);
    }
    return row;
  }
  // A slider with its number; the number can be typed past the slider's ends, up to the control's.
  const row = el("label", "eslider"), range = el("input"), num = el("input");
  range.type = "range"; num.type = "number";
  for (const i of [range, num]) Object.assign(i, { min: c.min, max: c.max, step: c.step });
  range.value = num.value = r2(v);
  range.oninput = () => { num.value = range.value; setOn(c, paths, range.value, true); };
  range.onchange = () => settle();
  num.oninput = () => { if (num.value !== "") { range.value = num.value; setOn(c, paths, num.value, true); } };
  num.onchange = () => { settle(); const now = E.at(st.cur, paths[0]); if (now && c.applies(now, ctxNow())) num.value = r2(c.get(now, ctxNow())); };
  let label = c.label;
  if (c.id.startsWith("ink")) {
    const d = +c.id.slice(3), ink = st.hooks.deck.press.inks[d], dot = el("span", "dot");
    dot.style.background = riso.inks[ink]?.hex ?? "#000";
    label = riso.inks[ink]?.name ?? ink;
    row.classList.add("edrum");
    row.append(dot);
  }
  row.append(el("span", null, label), range, num);
  return row;
}

const TITLES = { text: "text", shape: "shape", line: "line", ink: "ink", pattern: "pattern", print: "print", card: "card" };
function styleTab() {
  const paths = st.sel.length ? st.sel : [[0]], objs = paths.map((p) => E.at(st.cur, p)).filter(Boolean);
  const cx = ctxNow(), shown = C.controlsFor(objs, cx), out = [];
  if (!st.sel.length) out.push(el("p", "hint", "Pick something on the card, or draw with the tools on the left. Double-click a group to go inside it."));
  else if (objs.every((o) => o.type === "group")) out.push(el("p", "hint", "A group: double-click it to change what's in it."));
  for (const name of C.SECTIONS) {
    const here = shown.filter((c) => c.section === name);
    if (here.length) out.push(section(TITLES[name], here.map((c) => control(c, paths))));
  }
  if (st.sel.length) out.push(arrangeSection(objs));
  return out;
}

const chips = (options, onpick) => {
  const row = el("div", "echips");
  for (const [v, text] of options) { const b = el("button", null, text); b.onclick = () => onpick(v); row.append(b); }
  return row;
};
function arrangeSection(objs) {
  const n = st.sel.length, out = [];
  const sameList = new Set(st.sel.map((p) => p.slice(0, -1).join("."))).size === 1;
  const lineup = el("div", "eicons");
  for (const [how, glyph, label] of [["left", "⇤", "line up left"], ["center", "⇹", "line up centers"], ["right", "⇥", "line up right"], ["top", "⤒", "line up tops"], ["middle", "⇕", "line up middles"], ["bottom", "⤓", "line up bottoms"]]) {
    const b = el("button", null, glyph); b.title = b.ariaLabel = label;
    b.onclick = () => edit((c) => E.align(c, st.sel, how, st.withCard));
    lineup.append(b);
  }
  out.push(el("div", "sub", n > 1 && !st.withCard ? "line up with each other" : "line up with the card"), lineup);
  if (n > 1) {
    const row = el("label", "etoggle"), i = el("input");
    i.type = "checkbox"; i.checked = st.withCard;
    i.onchange = () => { st.withCard = i.checked; renderPanel(); };
    row.append(i, el("span", null, "with the card"));
    out.push(row);
  }
  if (n > 2) out.push(el("div", "sub", "spread out"), chips([["x", "across"], ["y", "down"]], (v) => edit((c) => E.spread(c, st.sel, v === "x"))));
  out.push(el("div", "sub", "order"), chips([["toBack", "to back"], ["back", "back"], ["front", "front"], ["toFront", "to front"]], (v) => order(v)));
  const g = n === 1 && objs[0].type === "group", more = [];
  if (n > 1 && sameList) more.push(["group", "group"]);
  if (g) more.push(["ungroup", "ungroup"]);
  more.push(["duplicate", "duplicate"], ["delete", "delete"]);
  out.push(el("div", "sub", ""), chips(more, (v) => ({ group: doGroup, ungroup: doUngroup, duplicate, delete: doDelete })[v]()));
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
    const del = el("button", "del", "×");
    del.title = del.ariaLabel = "delete";
    del.onclick = (e) => { e.stopPropagation(); doDelete([path]); };
    row.append(eye, name);
    const parent = E.at(st.cur, path.slice(0, -1));
    if (E.MASKABLE.has(o.type) && parent?.type === "group") {
      const m = el("button", "mask", "◐");
      m.title = m.ariaLabel = "make this the group's mask";
      m.onclick = (e) => { e.stopPropagation(); edit((c) => E.makeMask(c, path)); select([path.slice(0, -1)]); };
      row.append(m);
    }
    row.append(del);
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
      const del = el("button", "del", "×");
      del.title = del.ariaLabel = "delete this mask";
      del.onclick = () => edit((c) => { const g = E.at(c, path); g.mask.splice(k, 1); if (!g.mask.length) delete g.mask; });
      mr.append(el("span", "eye"), el("span", "lname", `mask · ${KIND[m.type]}`), b, del);
      list.append(mr);
    });
  }
  const tools = el("div", "erow");
  const gb = el("button", "t", "group"), ub = el("button", "t", "ungroup"), db = el("button", "t", "delete");
  gb.onclick = doGroup; ub.onclick = doUngroup; db.onclick = () => doDelete();
  gb.disabled = st.sel.length < 2 || new Set(st.sel.map((p) => p.slice(0, -1).join("."))).size > 1;
  ub.disabled = !(st.sel.length === 1 && E.at(st.cur, st.sel[0])?.type === "group");
  db.disabled = !st.sel.length;
  tools.append(gb, ub, db);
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
  if ((e.key === "Delete" || e.key === "Backspace") && st.sel.length) { doDelete(); e.preventDefault(); return; }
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
  if (!st.sel.length) return;
  let paths = [];
  edit((c) => { paths = E.duplicate(c, st.sel); });
  st.scope = null;
  select(paths);
}
function doDelete(paths = st.sel) {
  if (!paths.length) return;
  edit((c) => E.remove(c, paths));
  select([]);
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
