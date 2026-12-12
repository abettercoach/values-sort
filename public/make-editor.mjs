// The card editor (storyboard "the card editor"): one card at a time, printed live by its own press
// on the deck's paper. An instruction card is words, not a design: for one, the panel holds its
// blocks of text and lists and its tips, and the card prints as the board shows it. Tools on the left draw text, boxes, ovals and lines; the panel on the right
// has two tabs, style (the word, the shape, ink, pattern, print, arrange) and layers (order, groups,
// masks). The deck's cards run along the bottom; ‹ › step through them. Every change is kept as it's
// made (the deck screen saves it); undo and redo last while the maker is open.

import * as E from "./make-card-edit.mjs";
import * as C from "./make-card-controls.mjs";
import { newPress, applyPress, fontsOf, CARD, printFaces, printLayer, setPress, enqueue } from "./make-print.mjs";
import { LIMITS, linkOk, cardInks, cardScreens, cardPress } from "./deck.mjs?v=0.3";
import { reorderable, justDragged } from "./make-reorder.mjs";
import { renameOnCard, wordRuns } from "./make-word.mjs";
import { plainCard } from "./make-store.mjs";
import * as M from "./make-marks.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const r2 = (v) => Math.round(v * 100) / 100;

// Icons for the choices shown as icons (make-card-controls.mjs): lines of text in a box.
const icon = (lines) => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${lines.map(([x1, x2, y]) => `<line x1="${x1}" x2="${x2}" y1="${y}" y2="${y}"/>`).join("")}</svg>`;
const boxed = (lines) => icon(lines).replace("<line", `<rect x="2.5" y="2.5" width="15" height="15" rx="1.5"/><line`);
const ICONS = {
  "align-left": icon([[3, 17, 5], [3, 12, 9], [3, 15, 13], [3, 10, 17]]),
  "align-center": icon([[3, 17, 5], [5.5, 14.5, 9], [4, 16, 13], [6.5, 13.5, 17]]),
  "align-right": icon([[3, 17, 5], [8, 17, 9], [5, 17, 13], [10, 17, 17]]),
  "verticalAlign-top": boxed([[5.5, 14.5, 6], [5.5, 12, 9]]),
  "verticalAlign-middle": boxed([[5.5, 14.5, 8.5], [5.5, 12, 11.5]]),
};
const KIND = { text: "text", rect: "box", ellipse: "oval", triangle: "triangle", line: "line", group: "group", frame: "card" };
const PLAIN = new Set(["Plain card", "Plain cover"]);

const st = {
  hooks: null, // from the deck screen: { deck, mine, targets(), faceOf(t), labelOf(t), cardOf(t), save(t, card), addValue(after), close(t) }
  target: null, // "cover", "ins:<n>" (instruction card n, from 0) or a value's id
  cur: null, // the card being edited (artwork JSON; an instruction card's { blocks, tips })
  sel: [], // selected paths
  scope: null, // the group double-clicked into, if any
  tool: "select",
  tab: "style",
  withCard: false, // line up with the card rather than each other
  hidden: new WeakSet(), // objects hidden while editing (not saved)
  history: new Map(), // target → { undo: [], redo: [] }
  pending: null, // the card before a live change (a drag, a slider), until it settles
  sk: null, press: null, art: null, paper: null, placed: null, screens: "", W: 0, H: 0,
  // The view: a card unit u is at ox + u·k, oy + u·k on the sheet (CSS px). Fit is zoom 1.
  fit: 1, zoom: 1, k: 1, ox: 0, oy: 0,
};

// ---- opening, closing, moving between cards ---------------------------------------------------

/** Opens the editor on one of the deck's cards. */
export async function openEditor(hooks, target, opts = {}) {
  st.hooks = hooks;
  document.body.classList.add("in-editor");
  $("editor").hidden = false;
  await ensurePress();
  go(target);
  if (opts.word) { const w = $("e-panel").querySelector("input.eword"); w?.focus(); w?.select(); }
}
export const editorOpen = () => !$("editor").hidden;

function close() {
  stopTyping();
  settle();
  $("editor").hidden = true;
  document.body.classList.remove("in-editor");
  const t = st.target;
  st.target = null; st.cur = null; st.sel = [];
  st.hooks.close(t);
}

function go(target) {
  if (target !== st.target && st.hooks.locked?.(target)) { if (!st.target) close(); return; } // someone else has it open
  stopTyping();
  settle();
  st.hooks.at?.(target);
  st.target = target;
  st.cur = structuredClone(st.hooks.cardOf(target));
  if (st.press) usePress(pressNow()); // this card's inks and screens
  st.sel = []; st.scope = null; st.hidden = new WeakSet();
  if (!st.history.has(target)) st.history.set(target, { undo: [], redo: [] });
  $("editor").classList.toggle("ins", isIns());
  if (isIns()) { if (st.tab === "layers") st.tab = "style"; st.insAt = 0; if (!st.cur.blocks.length) st.cur.blocks.push({ type: "text", text: "" }); }
  setTool("select");
  fitView();
  show(); renderTop(); renderStrip(); renderPanel();
}
/** The cards the strip and ‹ › go through: the cover and instruction cards, or the values (never
 *  mixed). */
const introCard = (t) => t === "cover" || t.startsWith("ins:");
const groupTargets = () => st.hooks.targets().filter((t) => introCard(t) === introCard(st.target));
function step(d) {
  const ts = groupTargets(), i = ts.indexOf(st.target);
  const j = Math.min(ts.length - 1, Math.max(0, i + d));
  if (j !== i) go(ts[j]);
}

// ---- the press and the view ---------------------------------------------------------------------

/** The inks the open card prints in: a value's own over the deck's (deck.mjs cardInks), else the deck's. */
const inksNow = () => cardInks(st.hooks.deck, st.target && st.hooks.valueOf(st.target));
/** The press the open card prints on: a value's own inks and screens over the deck's (deck.mjs cardPress). */
const pressNow = () => cardPress(st.hooks.deck, st.target && st.hooks.valueOf(st.target));

/** The editor's own live press, its sheet the whole stage, set to the deck's press. */
async function ensurePress() {
  const host = $("e-canvas"), box = $("e-stage").getBoundingClientRect();
  const W = Math.round(Math.min(1600, Math.max(400, box.width))), H = Math.round(Math.min(1200, Math.max(360, box.height)));
  if (!st.sk) await new Promise((ok) => new p5((sk) => { sk.setup = () => { sk.createCanvas(W, H, sk.WEBGL); sk.noLoop(); st.sk = sk; ok(); }; }, host));
  else if (st.W !== W || st.H !== H) st.sk.resizeCanvas(W, H);
  st.W = W; st.H = H;
  usePress(pressNow());
  st.fit = (Math.min(W, H) * 0.84) / CARD;
  const ov = $("e-over");
  ov.setAttribute("width", W); ov.setAttribute("height", H); ov.setAttribute("viewBox", `0 0 ${W} ${H}`);
  $("e-sheet").style.width = W + "px"; $("e-sheet").style.height = H + "px";
}
/** Sets the editor's press to `p`: a new one when its size or screen kinds changed (the card in it
 *  placed again), else its settings. */
function usePress(p) {
  const { W, H } = st;
  if (!st.press || st.pw !== W || st.ph !== H || st.screens !== p.screens.join()) {
    st.art?.remove(); st.press?.remove(); st.pw = W; st.ph = H;
    st.press = newPress(st.sk, p, W, H);
    st.art = riso.artwork(st.press, { atlasSize: 4096, defaultFont: "Space Grotesk", fonts: printFaces });
    st.screens = p.screens.join();
    const paper = riso.artwork.parse({ schema: "riso-artwork", version: 1, units: "px", items: [{ type: "rect", x: 0, y: 0, w: W, h: H, swatch: "paper", knockout: true }] }).artwork;
    st.paper = st.art.place(paper, { x: 0, y: 0, pinned: false });
    st.placed = null;
    if (st.cur) show();
  }
  applyPress(st.press, p);
  // The deck's boil, as on the board (boil.js): a new pull several times a second while the editor's open.
  st.press.boil = (window.RISO_BOIL[st.hooks.deck.press.texture?.boil] ?? window.RISO_BOIL.off)(st.press);
  pressView();
  boilLoop();
}
let boiling = false;
/** Prints a new pull at the boil's rate while the editor is open and the deck boils. */
function boilLoop() {
  if (boiling) return;
  const rate = () => (editorOpen() && st.press?.boil?.rate) || 0;
  if (!rate()) return;
  boiling = true;
  const tick = () => {
    if (!rate()) { boiling = false; return; }
    if (st.art && !st.art.stats.pending) st.press.print(); // a new pull (drawing still under way: paint() prints)
    setTimeout(tick, 1000 / rate());
  };
  tick();
}

/** The whole card, in the middle of the stage. */
function fitView() { setView(1, (st.W - CARD * st.fit) / 2, (st.H - CARD * st.fit) / 2); }
// As on the board: the card lies still on the press's sheet and the view moves over it, so its dots
// and grain go with it as it's panned and zoomed (they aren't held on the screen).
/** Where the card lies on the sheet (the press's units, mm): its corner at the sheet's origin, at the fit's size. */
const cardOnSheet = () => ({ x: 0, y: 0, scale: st.fit });
/** The press's view to the editor's: the sheet point at the canvas's corner, and the zoom. The
 *  paper follows the view, covering the canvas. */
function pressView() {
  if (!st.press) return;
  const v = st.press.view, mm = 96 / 25.4;
  v.x = -st.ox / (mm * st.zoom); v.y = -st.oy / (mm * st.zoom); v.zoom = st.zoom;
  st.press.display.zoomedOut = "coarsen"; // zoomed out: a coarser ruling, as on the board
  if (window.RISO_RUNS) st.press.display.texture = "canvas"; // the side build: grain held on the screen, as on the board
  st.paper?.move({ x: v.x, y: v.y, scale: 1 / st.zoom });
  if (st.placedFit !== st.fit) { st.placedFit = st.fit; st.placed?.move(cardOnSheet()); }
}
/** A canvas point (CSS px) on the press's sheet (mm), and back: where hit() and bounds() look and answer. */
const toSheet = (x, y) => { const v = st.press.view, k = (96 / 25.4) * v.zoom; return [v.x + x / k, v.y + y / k]; };
const toCanvas = (x, y) => { const v = st.press.view, k = (96 / 25.4) * v.zoom; return [(x - v.x) * k, (y - v.y) * k]; };
function setView(zoom, ox, oy) {
  st.zoom = zoom; st.k = st.fit * zoom; st.ox = ox; st.oy = oy;
  pressView();
  $("e-zoom").textContent = Math.round(zoom * 100) + "%";
  $("e-sheet").dataset.view = [ox, oy, st.k].join(" "); // where the card is: for the browser tests
  paint();
}
/** Zooms by `f` keeping the point (px, py) on the sheet where it is. */
function zoomAt(f, px = st.W / 2, py = st.H / 2) {
  const z = Math.min(12, Math.max(0.4, st.zoom * f)), g = z / st.zoom;
  setView(z, px - (px - st.ox) * g, py - (py - st.oy) * g);
}
const X = (u) => st.ox + u * st.k, Y = (u) => st.oy + u * st.k;
const unit = (p) => ({ x: (p.x - st.ox) / st.k, y: (p.y - st.oy) / st.k });

/** The instruction card being edited (its index), or -1. */
const insN = () => (st.target?.startsWith("ins:") ? +st.target.slice(4) : -1);
const isIns = () => insN() >= 0;
const viewCard = () => (isIns() ? insArt().art : E.viewCard(st.cur, (o) => st.hidden.has(o)));
/** An instruction card's lines wrap by its fonts' measures: they're loaded before it's laid out. */
let insFontsReady = null;
const insFonts = () => (insFontsReady ??= Promise.all(instructionCards.FACES.map((f) => document.fonts.load(f).catch(() => {}))));
/** Why the press can't print the card as it is, or null. */
function problem() {
  const r = riso.artwork.parse(viewCard());
  return r.artwork ? null : r.errors.map((e) => e.message).join("; ");
}

/** Prints the card as it is now (it's been checked: see edit()). */
function show() {
  const r = riso.artwork.parse(viewCard());
  if (!r.artwork) { status(`This card can't print: ${r.errors[0]?.message}`); return; }
  if (isIns()) insFonts().then(() => { insArtMemo.key = ""; if (isIns()) st.placed?.set(riso.artwork.parse(viewCard()).artwork); paint(); });
  else fontsOf(st.cur).then(paint);
  if (!st.placed) { st.placed = st.art.place(r.artwork, { ...cardOnSheet(), pinned: false }); st.placedFit = st.fit; }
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
  fitChanged(st.cur.items, JSON.parse(before).items); // a text's frame is always as tall as its lines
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
  if (st.tab === "layers" && $("e-panel").querySelector(".elayers")) markLayers(); // in place, so a double-click on a row still lands
  else renderPanel();
  nameFirstTab();
  overlay();
}
/** The first tab: the card's own settings with nothing picked, the style of what's picked otherwise. */
function nameFirstTab() {
  document.querySelector('#e-tabs button[data-tab="style"]').textContent = st.sel.length ? "style" : "card";
}
/** The layers list shows what's selected, without being drawn again. */
function markLayers() {
  const keys = new Set(st.sel.map(key)), panel = $("e-panel");
  for (const r of panel.querySelectorAll(".elayer[data-path]")) r.classList.toggle("on", keys.has(r.dataset.path));
  const [gb, ub, db] = panel.querySelectorAll(".erow button.t");
  if (gb) gb.disabled = st.sel.length < 2 || new Set(st.sel.map((p) => p.slice(0, -1).join("."))).size > 1;
  if (ub) ub.disabled = !(st.sel.length === 1 && E.at(st.cur, st.sel[0])?.type === "group");
  if (db) db.disabled = !st.sel.length;
}
/** What a click at a hit path picks: the object at the top level, or inside the group you're in. */
function pick(path) {
  if (!path || path.length < 2) return null;
  if (st.scope && path.length > st.scope.length && key(path.slice(0, st.scope.length)) === key(st.scope)) return path.slice(0, st.scope.length + 1);
  return path.slice(0, 2);
}
/** What's under a point on the sheet: the press's own answer, except that text is easy to pick.
 *  Words are thin and small, so a click on or near a word's printed lines (between its letters, a
 *  few pixels off) picks it, unless something drawn above it is under the pointer. */
function hitAt(x, y) {
  if (!st.placed) return null;
  const r = st.art.hit(st.placed, ...toSheet(x, y)), t = textAt(x, y);
  if (!t) return r;
  if (!r) return { path: t };
  return above(t, r.path) || covers(E.at(st.cur, r.path)) ? { path: t } : r;
}
/** Whether path a prints above path b (later in drawing order). */
const above = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] > b[i]; return a.length > b.length; };
/** A background: covers most of the card, so text in front of it or behind it is what's meant. */
const covers = (o) => { const b = o && E.boxOf(o); return !!b && b.w * b.h > 0.6 * CARD * CARD; };
/** The topmost text whose printed letters are at (or within a few pixels of) a point, or null. */
function textAt(px, py) {
  const u = unit({ x: px, y: py }), pad = 8 / st.k;
  let best = null;
  for (const { path, o } of E.layers(st.cur)) {
    if (o.type !== "text" || (best && !above(path, best))) continue;
    if (path.some((_, i) => i > 0 && st.hidden.has(E.at(st.cur, path.slice(0, i + 1))))) continue;
    const ink = inkRect(o);
    if (!ink) continue;
    // The point in the text box's own axes (it turns about its middle).
    const a = (-(o.rotate ?? 0) * Math.PI) / 180, cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const lx = cx + (u.x - cx) * Math.cos(a) - (u.y - cy) * Math.sin(a) - o.x;
    const ly = cy + (u.x - cx) * Math.sin(a) + (u.y - cy) * Math.cos(a) - o.y;
    if (lx >= ink.x0 - pad && lx <= ink.x1 + pad && ly >= ink.y0 - pad && ly <= ink.y1 + pad) best = path;
  }
  return best;
}
/** Where a text's letters print, in its box's own units (from the box's top-left), or null. */
function inkRect(o) {
  let lines;
  try { lines = st.art.layoutText(o).filter((l) => l.text.trim()); } catch { return null; }
  if (!lines.length) return null;
  const size = (o.size ?? 16) * (o.stretch?.[1] ?? 1);
  return {
    x0: Math.min(...lines.map((l) => l.x)), x1: Math.max(...lines.map((l) => l.x + l.width)),
    y0: Math.min(...lines.map((l) => l.y)) - size * 0.75, y1: Math.max(...lines.map((l) => l.y)) + size * 0.22,
  };
}
/** A text's letters as four corners on the card (card units), turned as it prints. */
function inkCorners(o) {
  const r = inkRect(o);
  if (!r) return null;
  const a = ((o.rotate ?? 0) * Math.PI) / 180, cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  return [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map(([x, y]) => {
    const dx = o.x + x - cx, dy = o.y + y - cy;
    return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
  });
}
/** What an object looks like it takes up, card units: a text's letters, a group's contents. */
function visualBox(o) {
  if (!o || st.hidden.has(o)) return null;
  if (o.type === "text") { const cs = inkCorners(o); if (cs) { const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; } }
  if (o.type === "group") { const bs = (o.items ?? []).map(visualBox).filter(Boolean); return bs.length ? E.union(bs) : null; }
  return E.boxOf(o);
}
const inSel = (path) => path && st.sel.some((p) => key(path.slice(0, p.length)) === key(p));
/** The objects a marquee or a click can pick: the list you're in. */
const pickable = () => { const base = st.scope ?? [0]; return (E.at(st.cur, base)?.items ?? []).map((o, i) => [...base, i]).filter((p) => !st.hidden.has(E.at(st.cur, p))); };
const boxCorners = (b) => [[X(b.x), Y(b.y)], [X(b.x + b.w), Y(b.y)], [X(b.x + b.w), Y(b.y + b.h)], [X(b.x), Y(b.y + b.h)]];

// ---- the overlay: selection, hover, handles, guides --------------------------------------------

let hover = null, guides = [], drawBox = null, angleNote = null;
/** Where an object shows on the sheet, as four corners: a text's letters, around a group's
 *  contents (the press measures a group as nothing), any other object as the press prints it. */
function corners(path) {
  const o = E.at(st.cur, path);
  if (!o) return null;
  if (o.type === "group") { const b = visualBox(o); return b ? boxCorners(b) : null; }
  if (o.type === "text") { const cs = inkCorners(o); if (cs) return cs.map(([x, y]) => [X(x), Y(y)]); }
  return pressCorners(path);
}
/** An object's own box as the press measures it (a text: its text box), on the sheet. */
function pressCorners(path) {
  try { return st.art.bounds(st.placed, path)?.corners.map((c) => toCanvas(c[0] ?? c.x, c[1] ?? c.y)) ?? null; } catch { return null; }
}
/** One box around several objects, or a group, card units. */
const selBox = () => { const bs = selObjs().map(visualBox).filter(Boolean); return bs.length ? E.union(bs) : null; };
/** A group or several objects: they scale together, from one box around them. */
const together = () => st.sel.length > 1 || (st.sel.length === 1 && E.at(st.cur, st.sel[0])?.type === "group");
const boxOfCorners = (cs) => { const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
// The overlay is drawn aside and put in only when it differs: the press draws frames for a while after
// a change (type into the atlas, tiles at a new zoom), and the same handles, rebuilt each time, would
// come and go under the pointer.
let overlayWas = null;
function overlay() {
  const out = $("e-over"), ov = document.createElementNS("http://www.w3.org/2000/svg", "g");
  drawOverlay(ov);
  const now = ov.innerHTML;
  if (now === overlayWas) return;
  overlayWas = now;
  out.replaceChildren(...ov.childNodes);
}
function drawOverlay(ov) {
  if (!st.placed) return;
  const poly = (cs, cls) => ov.append(svg("polygon", { points: cs.map((c) => c.join(",")).join(" "), class: cls }));
  if (isIns()) { // the heading or block the panel's toolbar acts on
    const bx = insArt().boxes, b = insAt() === "heading" ? bx.heading : bx.blocks[st.insAt];
    if (b) poly(boxCorners(b), "insat");
    return;
  }
  if (st.scope) { const cs = corners(st.scope); if (cs) poly(cs, "scope"); }
  if (hover && !inSel(hover)) { const cs = corners(hover); if (cs) poly(cs, "hover"); }
  if (together()) {
    for (const p of st.sel) { const cs = corners(p); if (cs) poly(cs, "selpart"); }
    const b = selBox();
    if (b) poly(boxCorners(b), "sel");
  } else for (const p of st.sel) {
    // A text's outline is its frame (where its lines wrap), as in other editors; anything else's, as it prints.
    const cs = E.at(st.cur, p)?.type === "text" ? pressCorners(p) : corners(p);
    if (cs) poly(cs, "sel");
  }
  const rot = rotateKnob();
  if (rot) {
    ov.append(svg("line", { x1: rot.from[0], y1: rot.from[1], x2: rot.x, y2: rot.y, class: "knobline" }));
    ov.append(svg("circle", { cx: rot.x, cy: rot.y, r: 6, class: "knob", "data-h": "rotate" }));
  }
  for (const h of handles()) ov.append(svg("rect", { x: h.x - 5, y: h.y - 5, width: 10, height: 10, class: "handle", "data-h": h.id }));
  for (const g of guides) ov.append(svg("line", { ...g, class: "guide" }));
  if (drawBox) ov.append(svg("rect", { ...drawBox, class: drag?.kind === "marquee" ? "marquee" : "drawing" }));
  if (angleNote) { const t = svg("text", { x: angleNote.x + 14, y: angleNote.y - 10, class: "anglenote" }); t.textContent = angleNote.text; ov.append(t); }
}
/** Resize handles on one selected box, oval, triangle or text; a line's two ends. */
function handles() {
  if (!st.sel.length || st.tool !== "select" || drag?.kind === "rotate") return [];
  if (together()) { const b = selBox(); return b ? boxCorners(b).map((c, i) => ({ id: "s" + i, x: c[0], y: c[1] })) : []; }
  const o = E.at(st.cur, st.sel[0]);
  if (!o) return [];
  if (o.type === "line" && o.points.length === 4) return [0, 1].map((i) => ({ id: "p" + i, x: X(o.points[i * 2]), y: Y(o.points[i * 2 + 1]) }));
  if (!["rect", "ellipse", "triangle", "text"].includes(o.type)) return [];
  // A shape's corners, on its box; a text's on its frame, and the middle of its left and right sides (its
  // height is its lines', so there's nothing to drag up or down).
  const cs = pressCorners(st.sel[0]);
  if (!cs) return [];
  const hs = cs.map((c, i) => ({ id: "c" + i, x: c[0], y: c[1] }));
  if (o.type === "text") for (const i of [1, 3]) { const a = cs[i], b = cs[(i + 1) % 4]; hs.push({ id: "e" + i, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }); }
  return hs;
}
/** The turning knob: above the middle of the selection's top edge (one object: its own, turned). */
function rotateKnob() {
  if (!st.sel.length || st.tool !== "select") return null;
  let cs;
  const one = !together() && E.at(st.cur, st.sel[0]);
  if (one && one.type !== "line") cs = one.type === "text" ? pressCorners(st.sel[0]) : corners(st.sel[0]); // a text: above its frame
  else { const b = together() ? selBox() : visualBox(E.at(st.cur, st.sel[0])); cs = b && boxCorners(b); }
  if (!cs) return null;
  const top = [(cs[0][0] + cs[1][0]) / 2, (cs[0][1] + cs[1][1]) / 2], mid = [(cs[0][0] + cs[2][0]) / 2, (cs[0][1] + cs[2][1]) / 2];
  let dx = top[0] - mid[0], dy = top[1] - mid[1];
  const L = Math.hypot(dx, dy) || 1;
  if (L < 1) { dx = 0; dy = -1; } else { dx /= L; dy /= L; }
  return { from: top, x: top[0] + dx * 26, y: top[1] + dy * 26 };
}

// ---- pointer: select, move, resize, turn, draw, marquee, pan -------------------------------------

let drag = null, space = false;
function local(e) { const r = $("e-over").getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

function down(e) {
  if (typing) stopTyping(); // a press elsewhere ends typing first
  const p = local(e);
  if (e.button === 1 || (e.button === 0 && space)) { $("e-over").setPointerCapture(e.pointerId); drag = { kind: "pan", x: p.x, y: p.y }; $("e-over").classList.add("panning"); e.preventDefault(); return; }
  if (e.button !== 0 || isIns()) return;
  $("e-over").setPointerCapture(e.pointerId);
  if (st.tool !== "select") { drag = { kind: "draw", x0: p.x, y0: p.y, x: p.x, y: p.y }; return; }
  const h = e.target.dataset?.h;
  if (h === "rotate") { drag = startRotate(p); return; }
  if (h?.[0] === "s") { drag = startScale(+h[1]); return; }
  if (h) { drag = startResize(h, p, e.altKey); return; }
  const r = hitAt(p.x, p.y), deep = (e.metaKey || e.ctrlKey) && r?.path?.length > 1; // ⌘-click: straight to what's inside groups
  if (deep) st.scope = r.path.length > 2 ? r.path.slice(0, -1) : null;
  const path = deep ? r.path : pick(r?.path);
  if (!path) { drag = { kind: "marquee", x0: p.x, y0: p.y, x: p.x, y: p.y, add: e.shiftKey }; return; }
  if (e.shiftKey) { select([path], true); drag = null; return; }
  const wasSel = st.sel.length === 1 && key(st.sel[0]) === key(path);
  if (!inSel(r.path)) select([path]);
  let dup = false;
  if (e.altKey) { // option: the move takes copies, left where they were
    let copies = [];
    if (!edit((c) => { copies = st.sel.map((q) => E.add(c, structuredClone(E.at(c, q)))); }, true)) return;
    st.scope = null; st.sel = copies; dup = true;
    renderPanel();
  }
  drag = { kind: "move", x0: p.x, y0: p.y, moved: false, dup, wasSel, applied: { x: 0, y: 0 }, box: selBox(), targets: snapTargets() };
}
function move(e) {
  const p = local(e);
  if (!drag) {
    if (st.tool === "select" && !isIns()) { const r = hitAt(p.x, p.y), np = pick(r?.path); if (key(np ?? []) !== key(hover ?? [])) { hover = np; overlay(); } }
    return;
  }
  if (drag.kind === "pan") { setView(st.zoom, st.ox + p.x - drag.x, st.oy + p.y - drag.y); drag.x = p.x; drag.y = p.y; return; }
  if (drag.kind === "draw") { drawTo(drag, p, e.shiftKey, e.altKey); return; }
  if (drag.kind === "marquee") { drag.x = p.x; drag.y = p.y; drawBox = rectOf(drag); overlay(); return; }
  if (drag.kind === "move") {
    if (!drag.moved && Math.hypot(p.x - drag.x0, p.y - drag.y0) < 3) return;
    drag.moved = true;
    let dx = (p.x - drag.x0) / st.k, dy = (p.y - drag.y0) / st.k;
    guides = [];
    if (!(e.metaKey || e.ctrlKey) && drag.box) ({ dx, dy } = snap(drag.box, dx, dy, drag.targets));
    const ddx = dx - drag.applied.x, ddy = dy - drag.applied.y;
    drag.applied = { x: dx, y: dy };
    edit(() => selObjs().forEach((o) => E.moveBy(o, ddx, ddy)), true);
    return;
  }
  if (drag.kind === "rotate") { rotateTo(drag, p, e.shiftKey); return; }
  if (drag.kind === "scale") { scaleTo(drag, p); return; }
  if (drag.kind === "side") { sideTo(drag, p); return; }
  if (drag.kind === "scaleText") { scaleTextTo(drag, p, e.shiftKey); return; }
  if (drag.kind === "resize") resizeTo(drag, p, e.shiftKey);
}
function up(e) {
  const d = drag;
  drag = null; guides = []; angleNote = null; drawBox = null;
  $("e-over").classList.remove("panning");
  if (d?.kind === "draw") { d.path ? drawn(d) : create(d); return; }
  if (d?.kind === "marquee") { finishMarquee(d); return; }
  if (d?.kind === "move" && d.dup && !d.moved) edit(() => selObjs().forEach((o) => E.moveBy(o, 10, 10)), true); // option-click: a copy, just beside
  // A click on a text that was already the one selected: typing in it, the caret at its end.
  if (d?.kind === "move" && !d.moved && !d.dup && d.wasSel && st.sel.length === 1 && E.at(st.cur, st.sel[0])?.type === "text") { startTyping(st.sel[0], e ? { x: e.clientX, y: e.clientY } : "end"); return; }
  settle(); renderPanel(); overlay();
}
function dbl(e) {
  // Its first click already opened the text for typing: the word there, selected.
  if (typing) { const a = typing.area, [s0, s1] = wordAt(a.value, caretAt(a, e.clientX, e.clientY)); a.focus(); a.setSelectionRange(s0, s1); return; }
  const p = local(e), r = hitAt(p.x, p.y);
  if (!r) return;
  const path = pick(r.path), o = path && E.at(st.cur, path);
  if (o?.type === "group" && r.path.length > path.length) { st.scope = path; select([r.path.slice(0, path.length + 1)]); return; }
  if (o?.type === "text") startTyping(path, { x: e.clientX, y: e.clientY, word: true }); // the word double-clicked, selected
}

// ---- text boxes -----------------------------------------------------------------------------------
// As in other design editors (Figma's "auto height", Canva's text boxes): a text has a frame, the box its
// lines wrap in, and the selection is that frame, with a handle on each corner and side. A side moves that
// side (the lines wrap again, the type as it is); a corner moves two (shift keeps the frame's shape);
// option on a corner scales the type and the frame together, evenly. The frame always fits its lines: a
// new line, or a narrower frame that makes the words wrap, makes it taller (it never cuts lines off).
//
// Typing happens on the card: double-click a text (the word there selected), click it again once it's
// selected (the caret where you click), press Enter, or draw a new one. A real text field lies over the
// frame, set by the press's own measures (its line pitch, where its baselines fall, its alignment,
// spacing and stretch), so the caret, arrow keys, selecting, copy and paste and undo are the browser's
// own. Its letters are invisible: what shows is the card, printed again as you type. Escape, or a click
// elsewhere, ends it: one undo step for all of it.

const TEXT = { size: 16, weight: 400, leading: 1.25, inset: 0 }; // the press's defaults (riso.artwork)

/** A text's lines as the press sets them, and its line pitch: { lines, pitch }. */
function textLines(o) {
  const pitch = (o.size ?? TEXT.size) * (o.leading ?? TEXT.leading) * (o.stretch?.[1] ?? 1);
  let lines = null;
  try { lines = st.art?.layoutText?.(o) ?? null; } catch {}
  return { lines, pitch };
}
/** The height a text's frame needs for its lines, or null when the press can't measure it yet. */
function neededHeight(o) {
  const { lines, pitch } = textLines(o);
  return lines ? Math.max(1, lines.length) * pitch + 2 * (o.inset ?? TEXT.inset) : null;
}
/** Makes a text's frame exactly as tall as its lines (Figma's "auto height"), taller or shorter. `keep`
 *  is the edge that stays: "top", "bottom", or "middle"; by default its top, or its middle for lines set
 *  in the middle. Either way its lines print where they did. */
function fitHeight(o, keep) {
  if (o?.type !== "text") return;
  const need = neededHeight(o);
  if (need == null || Math.abs(need - (o.h ?? 0)) < 0.01) return;
  keep ??= o.verticalAlign === "middle" ? "middle" : "top";
  const grow = need - (o.h ?? 0), a = ((o.rotate ?? 0) * Math.PI) / 180;
  // The middle moves half the change along the frame's own down (or up, keeping its bottom).
  const m = keep === "top" ? grow / 2 : keep === "bottom" ? -grow / 2 : 0;
  const cx = o.x + o.w / 2 - Math.sin(a) * m, cy = o.y + o.h / 2 + Math.cos(a) * m;
  o.h = r2(need); o.x = r2(cx - o.w / 2); o.y = r2(cy - o.h / 2);
}
/** After any change to the card: each text that changed (or is new) fits its lines. Texts nobody touched
 *  keep their frames as they are. */
function fitChanged(items, before) {
  items?.forEach((o, i) => {
    const was = before?.[i];
    if (o?.type === "text" && JSON.stringify(o) !== JSON.stringify(was)) fitHeight(o);
    if (o?.items) fitChanged(o.items, was?.items);
  });
}

let typing = null; // { path, area, box: { x, y, w, turn, sx, sy } }
/** The ink a text prints in, as a colour on screen. */
function textInk(o) {
  const amounts = o.inks ?? st.cur.swatches?.[o.swatch]?.inks ?? { 0: 1 };
  const [drum, a] = Object.entries(amounts).sort((x, y) => y[1] - x[1])[0] ?? ["0", 1];
  const hex = riso.inks[inksNow()[+drum]]?.hex ?? "#1d1c1a";
  return a < 1 ? `color-mix(in srgb, ${hex} ${Math.round(a * 100)}%, transparent)` : hex;
}
/** Where the font puts a line's baseline in a CSS line box `L` tall (its ascent and descent, measured). */
const measurer = document.createElement("canvas").getContext("2d");
function cssBaseline(font, L) {
  measurer.font = font;
  const m = measurer.measureText("Hg"), A = m.fontBoundingBoxAscent ?? L * 0.8, D = m.fontBoundingBoxDescent ?? L * 0.2;
  return (L - (A + D)) / 2 + A;
}
/** Lays the text field over its text's frame, as the press sets the text now. */
function placeField() {
  const t = typing, o = t && E.at(st.cur, t.path);
  if (!o) return;
  const cs = pressCorners(t.path);
  if (!cs) return;
  const [a, b, , d] = cs, w = Math.hypot(b[0] - a[0], b[1] - a[1]), h = Math.hypot(d[0] - a[0], d[1] - a[1]);
  const k = w / (o.w || w), turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const [sx, sy] = o.stretch ?? [1, 1]; // the press stretches the letters: the field too, about its corner
  const size = (o.size ?? TEXT.size) * k, L = size * (o.leading ?? TEXT.leading); // in the field's own (unstretched) px
  const font = `${o.italic ? "italic " : ""}${o.weight ?? TEXT.weight} ${size}px "${o.font ?? "Space Grotesk"}", sans-serif`;
  const inset = (o.inset ?? TEXT.inset) * k, { lines } = textLines(o);
  // The press's first baseline: 0.8 of a line down from the top of its lines (or of the middle block).
  const top = o.verticalAlign === "middle" ? (h / sy - lines.length * L) / 2 : inset;
  const shift = top + 0.8 * L - cssBaseline(font, L); // from the field's own first baseline to the press's
  const area = t.area;
  Object.assign(area.style, {
    left: a[0] + "px", top: a[1] + "px", width: w / sx + "px", height: h / sy + "px",
    transform: `rotate(${turn}rad) scale(${sx}, ${sy}) translateY(${shift}px)`,
    font, lineHeight: L + "px", letterSpacing: (o.tracking ?? 0) * k + "px", textTransform: o.caps ? "uppercase" : "none",
    textAlign: o.align ?? "left", padding: `0 ${inset}px`, color: "transparent", caretColor: textInk(o),
  });
  t.box = { x: a[0], y: a[1] + shift * sy, w: w / sx, turn, sx, sy };
}
/** Where in the text field a point on the page falls (the field may be turned and stretched): the
 *  letter's index. Measured on an unturned copy of the field, letter by letter. */
function caretAt(area, cx, cy) {
  const r = typing?.box;
  if (!r) return area.value.length;
  const sheet = $("e-sheet").getBoundingClientRect(), px = cx - sheet.left - r.x, py = cy - sheet.top - r.y;
  const c = Math.cos(-r.turn), sn = Math.sin(-r.turn), lx = (px * c - py * sn) / r.sx, ly = (px * sn + py * c) / r.sy;
  const cs = getComputedStyle(area), m = el("div");
  for (const k of ["font", "lineHeight", "letterSpacing", "textTransform", "textAlign", "padding", "whiteSpace", "overflowWrap", "boxSizing"]) m.style[k] = cs[k];
  Object.assign(m.style, { position: "absolute", left: "0", top: "0", width: r.w + "px", visibility: "hidden" });
  const spans = [...area.value].map((ch) => { const sp = el("span", null, ch); m.append(sp); return sp; });
  m.append(el("span", null, "​"));
  $("e-sheet").append(m);
  const base = m.getBoundingClientRect();
  let best = ly < 0 ? 0 : area.value.length, bestD = Infinity;
  spans.forEach((sp, i) => {
    const q = sp.getBoundingClientRect(), x0 = q.left - base.left, y0 = q.top - base.top;
    if (ly < y0 || ly > y0 + q.height) return; // another line
    for (const [x, at] of [[x0, i], [x0 + q.width, i + 1]]) { const dd = Math.abs(lx - x); if (dd < bestD) { bestD = dd; best = at; } }
  });
  m.remove();
  return best;
}
/** The word round letter `i`: [start, end]. */
function wordAt(text, i) {
  let a = i, b = i;
  while (a > 0 && /[\p{L}\p{N}'’-]/u.test(text[a - 1])) a--;
  while (b < text.length && /[\p{L}\p{N}'’-]/u.test(text[b])) b++;
  return [a, b];
}
/** Starts typing in the text at `path`: everything in it selected ("all"), the caret at its end ("end"),
 *  or where the pointer is ({ x, y } on the page; with word: the word there selected). */
function startTyping(path, caret = "all") {
  stopTyping();
  const o = E.at(st.cur, path);
  if (o?.type !== "text" || isIns()) return;
  settle();
  select([path]);
  const area = el("textarea", "e-typing");
  area.value = o.text; area.maxLength = C.TEXT_MAX; area.spellcheck = false;
  area.setAttribute("aria-label", "Text on the card");
  area.oninput = () => {
    edit((c) => { const x = E.at(c, path); if (x) x.text = area.value; }, true);
    placeField(); overlay();
  };
  area.onblur = () => stopTyping();
  area.addEventListener("pointerdown", (e) => e.stopPropagation()); // a click in the field is the field's
  area.addEventListener("dblclick", (e) => { const [s0, s1] = wordAt(area.value, caretAt(area, e.clientX, e.clientY)); area.setSelectionRange(s0, s1); });
  typing = { path, area, box: null };
  $("e-sheet").append(area);
  placeField();
  area.focus();
  if (caret === "all") area.select();
  else if (caret === "end") area.setSelectionRange(area.value.length, area.value.length);
  else {
    const i = caretAt(area, caret.x, caret.y), [s0, s1] = caret.word ? wordAt(area.value, i) : [i, i];
    area.setSelectionRange(s0, s1);
  }
  overlay();
}
/** Done typing: the text is one undo step, and the panel shows it. */
function stopTyping() {
  if (!typing) return;
  const t = typing;
  typing = null;
  t.area.onblur = null; t.area.remove();
  settle(); renderPanel(); overlay();
}

/** A handle pressed. A shape's corner: its box, from the opposite corner. A text's: its frame, from a corner
 *  or a side (the lines wrap again, the type as it is); with option, a corner scales the type with the
 *  frame. A line's end: that end. The handle keeps its distance from the pointer. */
function startResize(h, p, alt = false) {
  const path = st.sel[0];
  if (h[0] === "p") return { kind: "resize", path, end: +h[1] };
  const o = E.at(st.cur, path), from = structuredClone(o);
  const cs = pressCorners(path).map((c) => unit({ x: c[0], y: c[1] })), at = unit(p);
  if (h[0] === "e") return { kind: "side", path, side: +h[1], from, at };
  const i = (+h[1] + 2) % 4, g = cs[+h[1]], fixed = cs[i], off = { x: g.x - at.x, y: g.y - at.y };
  const keep = i < 2 ? "top" : "bottom"; // a text's frame keeps the edge its fixed corner is on
  if (o?.type === "text" && alt) return { kind: "scaleText", path, fixed, corner: g, off, from, keep };
  return { kind: "resize", path, fixed, off, from, keep };
}
/** Dragging one side of a text's frame: that side follows the pointer, the opposite one stays. */
function sideTo(d, p) {
  const f = d.from, u = unit(p), a = ((f.rotate ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const dx = u.x - d.at.x, dy = u.y - d.at.y, lx = dx * c + dy * s, ly = -dx * s + dy * c; // the pointer's move, in the frame's axes
  // side 0 top, 1 right, 2 bottom, 3 left: its new width and height, and which way the frame grows
  const [w, h, dirx, diry] = [[f.w, f.h - ly, 0, -1], [f.w + lx, f.h, 1, 0], [f.w, f.h + ly, 0, 1], [f.w - lx, f.h, -1, 0]][d.side].map((v, i) => (i < 2 ? Math.max(8, v) : v));
  const mx = (dirx * (w - f.w)) / 2, my = (diry * (h - f.h)) / 2; // the middle moves half the growth, toward the side dragged
  const ncx = f.x + f.w / 2 + mx * c - my * s, ncy = f.y + f.h / 2 + mx * s + my * c;
  edit(() => {
    const o = E.at(st.cur, d.path);
    if (!o) return;
    Object.assign(o, { x: r2(ncx - w / 2), y: r2(ncy - h / 2), w: r2(w), h: r2(h) });
  }, true);
}
/** Option-dragging a text's corner: the type scales with the frame, from the opposite corner. The height sets
 *  the type size and what the width adds beyond that stretches the letters across; with shift, evenly. */
function scaleTextTo(d, p, even) {
  const u = unit(p), to = { x: u.x + d.off.x, y: u.y + d.off.y };
  edit(() => {
    const o = E.at(st.cur, d.path);
    if (!o) return;
    Object.assign(o, structuredClone(d.from));
    if (even) { // along the diagonal, however the pointer goes
      const v = { x: d.corner.x - d.fixed.x, y: d.corner.y - d.fixed.y }, L2 = v.x * v.x + v.y * v.y || 1;
      const k = Math.max(0.05, ((to.x - d.fixed.x) * v.x + (to.y - d.fixed.y) * v.y) / L2);
      E.resize(o, d.fixed, { x: d.fixed.x + v.x * k, y: d.fixed.y + v.y * k });
    } else E.resize(o, d.fixed, to);
    E.fitText(o, d.from);
    if (even) { if (d.from.stretch) o.stretch = d.from.stretch.slice(); else delete o.stretch; } // the letters keep their shape
    fitHeight(o, d.keep);
  }, true);
  angleNote = { x: p.x, y: p.y, text: `${E.at(st.cur, d.path)?.size ?? ""} pt` };
}

/** A marquee picks what it touches in the list you're in; a click on nothing lets go of all. */
function finishMarquee(d) {
  const m = rectOf(d);
  if (m.width < 3 && m.height < 3) { if (!d.add) { st.scope = null; select([]); } else overlay(); return; }
  const hits = pickable().filter((p) => {
    const cs = corners(p);
    if (!cs) return false;
    const b = boxOfCorners(cs);
    return b.x1 >= m.x && b.x0 <= m.x + m.width && b.y1 >= m.y && b.y0 <= m.y + m.height;
  });
  if (d.add) select(hits, true); else select(hits);
}
function onWheel(e) {
  if (!editorOpen()) return;
  e.preventDefault();
  const p = local(e);
  if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y); // a pinch comes as ctrl + wheel
  else setView(st.zoom, st.ox - e.deltaX, st.oy - e.deltaY);
}

/** Things a move snaps to: the card's edges and middle, and the other objects beside it. */
function snapTargets() {
  const xs = [0, CARD / 2, CARD], ys = [0, CARD / 2, CARD];
  const selKeys = new Set(st.sel.map(key)), parent = st.sel[0]?.slice(0, -1) ?? [0];
  const list = E.at(st.cur, parent)?.items ?? [];
  list.forEach((o, i) => {
    if (selKeys.has(key([...parent, i])) || st.hidden.has(o)) return;
    const b = visualBox(o);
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
  if (sx) { dx += sx.v; guides.push({ x1: X(sx.at), x2: X(sx.at), y1: 0, y2: st.H }); }
  if (sy) { dy += sy.v; guides.push({ y1: Y(sy.at), y2: Y(sy.at), x1: 0, x2: st.W }); }
  return { dx, dy };
}

// A drag keeps paths, not objects: a refused change swaps the card for a copy.
/** Resizing one shape; shift keeps its shape. */
function resizeTo(d, p, keepRatio) {
  const u = unit(p);
  if (d.off) { u.x += d.off.x; u.y += d.off.y; }
  u.x = r2(u.x); u.y = r2(u.y);
  edit(() => {
    const o = E.at(st.cur, d.path);
    if (!o) return;
    if (d.end != null) { o.points[d.end * 2] = u.x; o.points[d.end * 2 + 1] = u.y; return; }
    E.resize(o, d.fixed, u, keepRatio);
    if (d.keep) fitHeight(o, d.keep); // a text: as tall as its lines, its fixed corner where it was
  }, true);
}
function startScale(i) {
  const b = selBox();
  if (!b || !b.w || !b.h) return null;
  const cs = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]], f = cs[(i + 2) % 4];
  return { kind: "scale", box: b, fixed: { x: f[0], y: f[1] }, paths: st.sel.map((p) => [...p]), orig: st.sel.map((p) => JSON.stringify(E.at(st.cur, p))) };
}
function scaleTo(d, p) {
  const u = unit(p);
  const s = Math.min(50, Math.max(0.02, Math.max(Math.abs(u.x - d.fixed.x) / d.box.w, Math.abs(u.y - d.fixed.y) / d.box.h)));
  edit((c) => d.paths.forEach((path, k) => {
    const { list, i } = E.slot(c, path), o = JSON.parse(d.orig[k]);
    E.scaleBy(o, s, d.fixed.x, d.fixed.y);
    list[i] = o;
  }), true);
  angleNote = { x: p.x, y: p.y, text: `${Math.round(s * 100)}%` };
}
/** Turning: about the middle of what's selected; shift turns in steps of 15°. */
function startRotate(p) {
  // About the middle of the selection's outline: one text's frame (as the press turns it), else what shows.
  const objs = selObjs(), one = objs.length === 1 && objs[0].type === "text" ? objs[0] : null, b = one ? null : selBox();
  if (!one && !b) return null;
  const c = one ? { x: one.x + one.w / 2, y: one.y + one.h / 2 } : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const a0 = Math.atan2(p.y - Y(c.y), p.x - X(c.x));
  return { kind: "rotate", c, a0, applied: 0, start: objs.length === 1 ? objs[0].rotate ?? 0 : 0 };
}
function rotateTo(d, p, steps) {
  let deg = ((Math.atan2(p.y - Y(d.c.y), p.x - X(d.c.x)) - d.a0) * 180) / Math.PI;
  if (steps) deg = Math.round((d.start + deg) / 15) * 15 - d.start;
  deg = Math.round(deg * 10) / 10;
  const by = deg - d.applied;
  d.applied = deg;
  edit(() => selObjs().forEach((o) => E.rotateBy(o, by, d.c.x, d.c.y)), true);
  let turned = ((d.start + deg + 180) % 360 + 360) % 360 - 180;
  angleNote = { x: p.x, y: p.y, text: `${Math.round(turned * 10) / 10}°` };
}

function rectOf(d) { return { x: Math.min(d.x0, d.x), y: Math.min(d.y0, d.y), width: Math.abs(d.x - d.x0), height: Math.abs(d.y - d.y0) }; }
/** Draws a new object where the pointer went: a click makes one of a usual size. */
/** Drawing a new shape: it's on the card from the first move, following the pointer, as it will print.
 *  Shift makes a box or oval a square or circle (a line: in steps of 45°); option draws it from its middle. */
function drawTo(d, p, shift, alt) {
  if (!d.path && Math.hypot(p.x - d.x0, p.y - d.y0) < 3) return; // not a drag yet: a click makes one its default size
  const tool = st.tool, a = unit({ x: d.x0, y: d.y0 }), u = unit(p);
  let dx = u.x - a.x, dy = u.y - a.y;
  if (tool === "line") {
    if (shift) { const t = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(dx, dy); dx = Math.cos(t) * L; dy = Math.sin(t) * L; }
  } else if (shift) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m; }
  const from = alt && tool !== "line" ? { x: a.x - dx, y: a.y - dy } : a, to = { x: a.x + dx, y: a.y + dy };
  const shape = tool === "line" ? { points: [from.x, from.y, to.x, to.y].map(r2) }
    : { x: r2(Math.min(from.x, to.x)), y: r2(Math.min(from.y, to.y)), w: r2(Math.max(1, Math.abs(to.x - from.x))), h: r2(Math.max(1, Math.abs(to.y - from.y))) };
  edit((c) => {
    const o = d.path && E.at(c, d.path);
    if (o) Object.assign(o, shape);
    else d.path = E.add(c, { ...E.newObject(tool, 0, 0, 0, 0), ...shape });
  }, true);
  if (d.path && !inSel(d.path)) { st.scope = null; st.sel = [d.path]; }
  overlay();
}
/** A shape drawn: the select tool again, the new shape selected; a text, typing in it. */
function drawn(d) {
  const tool = st.tool;
  setTool("select");
  settle();
  select([d.path]);
  if (tool === "text") startTyping(d.path);
}
function create(d) {
  const tool = st.tool, a = unit({ x: d.x0, y: d.y0 }), b = unit(d), o = E.newObject(tool, a.x, a.y, b.x, b.y);
  let path = null;
  edit((c) => { path = E.add(c, o); });
  st.scope = null;
  setTool("select");
  if (!path) return;
  select([path]);
  if (tool === "text") startTyping(path);
}

function setTool(t) {
  st.tool = t;
  for (const b of document.querySelectorAll("#e-rail [data-tool]")) b.classList.toggle("on", b.dataset.tool === t);
  $("e-over").classList.toggle("drawing", t !== "select");
  overlay();
}

// ---- the top bar and the strip ------------------------------------------------------------------

function renderTop() {
  const ts = groupTargets(), i = ts.indexOf(st.target);
  $("e-name").textContent = st.hooks.labelOf(st.target);
  $("e-count").textContent = `${i + 1} of ${ts.length}`;
  $("e-prev").disabled = i <= 0; $("e-next").disabled = i >= ts.length - 1;
  const h = st.history.get(st.target);
  $("e-undo").disabled = !h?.undo.length; $("e-redo").disabled = !h?.redo.length;
}
/** Redraws the strip, if the editor is open: the deck screen calls it when new stills are printed. */
export function refreshStrip() { if (editorOpen() && st.target) renderStrip(); }
function renderStrip() {
  const row = $("e-cards"), intro = introCard(st.target);
  $("e-strip").querySelector(".caps").textContent = intro ? "cover + instructions" : "the values";
  row.replaceChildren(...groupTargets().map((t) => {
    const b = el("button", "ecard" + (t === st.target ? " on" : ""));
    b.dataset.t = t;
    b.title = st.hooks.labelOf(t);
    const face = st.hooks.faceOf(t);
    if (face) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const k = face.width / (150 + 12); // the still has 6px of bleed around a 150px card
      c.getContext("2d").drawImage(face, 6 * k, 6 * k, 150 * k, 150 * k, 0, 0, 128, 128);
      b.append(c);
    } else b.append(el("span", null, st.hooks.labelOf(t)));
    b.onclick = () => { if (!justDragged(b)) go(t); };
    if (t !== "cover") { b.dataset.movable = ""; reorderable(b, { list: () => [...row.querySelectorAll(".ecard[data-movable]")], onDrop: (from, to) => reorderStrip(intro, from, to) }); }
    return t === st.target ? [b, cardActions(intro)] : b;
  }).flat());
  row.querySelector(".on")?.scrollIntoView({ inline: "nearest", block: "nearest" });
}
/** Beside the card open now, in the strip: a new card just after it, and a copy of it just after it
 *  (not of the cover: there's one), each opened in its place. */
function cardActions(intro) {
  const box = el("span", "ecard-acts"), t = st.target;
  const b = (glyph, label, fn) => { const x = el("button", null, glyph); x.title = x.ariaLabel = label; x.onclick = fn; box.append(x); };
  b("+", intro ? "a new instruction card, just after this one" : "a new value, just after this one", intro
    ? () => deckChange(() => st.hooks.addInstruction(t === "cover" ? -1 : +t.slice(4)))
    : () => { const id = st.hooks.addValue(t); if (id) { go(id); renderStrip(); } });
  if (t !== "cover") b("⧉", "duplicate: a copy of this card, just after it", () => deckChange(() => st.hooks.duplicate(t)));
  return box;
}

// ---- the panel ----------------------------------------------------------------------------------

function setTab(t) { st.tab = t; renderPanel(); }
function renderPanel() {
  const box = $("e-panel");
  if (box.contains(document.activeElement) && document.activeElement.matches("textarea, input[type=number], input.eheading, input.eword, input.eurl") && st.pending != null) return; // mid-typing: leave the fields be
  for (const b of document.querySelectorAll("#e-tabs button")) b.classList.toggle("on", b.dataset.tab === st.tab);
  box.replaceChildren(...(st.tab === "press" ? pressTab() : isIns() ? insPanel() : st.tab === "layers" ? layersTab() : styleTab()));
  nameFirstTab();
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
    if (c.tip) row.title = c.tip;
    return row;
  }
  if (c.groups) return fontPicker(c, paths, v);
  if (c.kind === "choice" && c.options.length > 4) {
    const row = el("label", "eselect"), sel = el("select");
    for (const [x, text] of c.options) sel.append(new Option(text, x, false, String(x) === String(v)));
    sel.onchange = () => setOn(c, paths, sel.value);
    row.append(el("span", null, c.label), sel);
    return row;
  }
  if (c.kind === "choice") {
    const row = el("div", "echips" + (c.icons ? " icons" : ""));
    if (c.label || c.icons) row.append(el("span", null, c.label));
    for (const [x, text, tip] of c.options) {
      const b = el("button", String(x) === String(v) ? "on" : "", c.icons ? null : text);
      if (c.icons) { b.innerHTML = ICONS[`${c.id}-${x}`] ?? text; b.title = text; b.setAttribute("aria-label", text); }
      if (tip) b.title = tip;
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
    const d = +c.id.slice(3), ink = inksNow()[d], dot = el("span", "dot");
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
  const value = !st.sel.length && st.hooks.valueOf?.(st.target);
  if (value) out.push(valueSection(value));
  if (!st.sel.length) out.push(el("p", "hint", "Pick something on the card, or draw with the tools on the left. Double-click a group to go inside it."));
  else if (objs.every((o) => o.type === "group")) out.push(el("p", "hint", "A group: double-click it, or ⌘-click what's in it, to change what's in it."));
  for (const name of C.SECTIONS) {
    const here = shown.filter((c) => c.section === name);
    if (here.length) out.push(section(TITLES[name], here.map((c) => control(c, paths))));
  }
  if (st.sel.length) out.push(arrangeSection(objs));
  return out;
}

// ---- a value's word and meaning (the card's style, with nothing picked) ---------------------------

// Renaming starts each time from the word and card as they were when the field was focused, so typing
// through a short word on the way to a long one doesn't lose a split word's cut.
let renaming = null; // { word, card } while the word field has focus
/** A value's screen on drum i: its kind (or the deck's), and its ruling and angle (empty: the deck's). */
function screenRow(value, i) {
  const deck = st.hooks.deck, own = value.screens?.[i] ?? {}, d = cardScreens(deck, null)[i];
  const set = (part, x) => {
    const all = (value.screens ?? deck.press.screens.map(() => null)).map((s) => (s ? { ...s } : {}));
    if (x === null || x === "") delete all[i][part]; else all[i][part] = x;
    st.hooks.setScreens(st.target, all);
    value = st.hooks.valueOf(st.target);
    usePress(pressNow()); st.press.print(); paint();
  };
  const row = el("div", "eselect efont einks escreen");
  const btn = el("button", "efont-btn", own.kind ?? "deck's");
  if (!own.kind) btn.title = `the deck's: ${d.kind}`;
  dropList(row, btn, `pass ${i + 1} screen`, [[null, [["", `deck's (${d.kind})`], ...SCREEN_KINDS.map((k) => [k, k])]]], own.kind ?? "",
    (k) => { set("kind", k || null); renderPanel(); });
  const field = (part, lo, hi, label) => {
    const n = el("input", "enum"); n.type = "number"; n.min = lo; n.max = hi; n.step = 1;
    n.value = own[part] ?? ""; n.placeholder = String(d[part]); n.title = `${label} (empty: the deck's, ${d[part]})`;
    n.setAttribute("aria-label", `pass ${i + 1} ${label}`);
    n.onchange = () => { const x = n.value === "" ? null : Math.min(hi, Math.max(lo, Math.round(+n.value))); if (x !== null) n.value = x; set(part, x); };
    return n;
  };
  row.append(el("span", null, "screen"), btn, field("lpi", 6, 80, "lines per inch"), el("span", "eunit", "lpi"), field("angle", -180, 180, "angle"), el("span", "eunit", "°"));
  return row;
}
const SCREEN_KINDS = ["dot", "square", "elliptical", "line", "grain", "bayer", "solid"];
const INK_NAMES = Object.keys(riso.inks).sort((a, b) => riso.inks[a].name.localeCompare(riso.inks[b].name));
function valueSection(value) {
  const word = el("input", "eword"), meaning = el("textarea", "emeaning"), note = el("div", "hint");
  word.type = "text"; word.value = value.word; word.maxLength = LIMITS.name; word.setAttribute("aria-label", "Word");
  meaning.value = value.meaning; meaning.rows = rowsFor(value.meaning); meaning.maxLength = LIMITS.text;
  meaning.placeholder = "add what it means, in a line"; meaning.setAttribute("aria-label", "Meaning");
  const plain = () => st.cur?.name === "Plain card";
  const showNote = () => {
    const from = renaming ?? { word: st.hooks.valueOf(st.target).word, card: st.cur };
    note.hidden = plain();
    note.textContent = wordRuns(from.card, from.word).length
      ? "Changing the word changes it on the card too."
      : "This card's design doesn't show the word, so the card won't change with it.";
  };
  word.onfocus = () => { renaming = { word: st.hooks.valueOf(st.target).word, card: structuredClone(st.cur) }; };
  word.oninput = () => {
    const w = word.value.trim().slice(0, LIMITS.name);
    if (!w || !renaming) return; // a value needs a word: an empty field keeps the last one
    st.hooks.setWord(st.target, w);
    if (plain()) { st.cur = plainCard(w); show(); keep(); } // a plain card is its word: no undo step
    else {
      const r = renameOnCard(renaming.card, renaming.word, w);
      if (r.follows) edit(() => { st.cur = structuredClone(r.card); }, true);
    }
    renderTop();
  };
  word.onchange = () => settle();
  word.onblur = () => { renaming = null; word.value = st.hooks.valueOf(st.target)?.word ?? word.value; showNote(); };
  meaning.oninput = () => st.hooks.setMeaning(st.target, meaning.value);
  showNote();
  const hide = el("label", "etoggle"), box = el("input");
  box.type = "checkbox"; box.checked = !!value.hidden;
  box.onchange = () => st.hooks.setHidden(st.target, box.checked);
  hide.append(box, el("span", null, "hidden in play"));
  hide.title = "A hidden value stays in the deck but doesn't show up in play";
  // Deleting the card: a second press says so. Only the deck's creator removes cards.
  const del = st.hooks.canRemove?.(st.target) && smallButton("delete card", "delete this value and its card from the deck", () => {
    if (!del.classList.contains("sure")) { del.classList.add("sure"); del.textContent = "delete it?"; return; }
    const t = st.target;
    settle();
    const next = st.hooks.removeValue(t);
    st.history.delete(t);
    if (next) deckChange(() => next); else close(); // the last value: back to the deck
  });
  return section("value", el("div", "sub", "word"), word, note, el("div", "sub", "meaning"), meaning, hide, del && (() => { const row = el("div", "erow"); row.append(del); return row; })());
}


// ---- the press tab: a value's own inks and screens, and the deck's press ----------------------------
// A value card: "this card" (its own inks and screens) over "the deck" (paper and texture, which are
// the deck's whatever card they're changed from). The cover and an instruction card print in the
// deck's inks: their press tab is the deck's press, every part of it.

/** A value's own inks and screens, drum by drum: the deck's, or one of its own. */
function ownInkRows(value) {
  const deckInks = st.hooks.deck.press.inks, own = value.inks ?? deckInks.map(() => null);
  const reprint = (inks) => { usePress({ ...pressNow(), inks }); st.press.print(); paint(); };
  return deckInks.map((deckInk, i) => {
    const row = el("div", "eselect efont edrum einks"), name = (k) => riso.inks[k]?.name ?? k;
    const btn = el("button", "efont-btn", own[i] ? name(own[i]) : `deck's (${name(deckInk)})`), dot = el("span", "dot");
    dot.style.background = riso.inks[own[i] ?? deckInk]?.hex ?? "#000";
    row.append(dot, el("span", null, `pass ${i + 1}`), btn);
    // Each ink with its colour; hovered (or arrowed to), the card prints in it until the list closes.
    dropList(row, btn, `pass ${i + 1} ink`, [[null, [["", `deck's (${name(deckInk)})`], ...INK_NAMES.map((k) => [k, name(k)])]]], own[i] ?? "",
      (k) => { const next = [...own]; next[i] = k || null; st.hooks.setInks(st.target, next); reprint(pressNow().inks); renderPanel(); },
      (o, k) => { const d = el("span", "dot"); d.style.background = riso.inks[k || deckInk]?.hex ?? "#000"; o.prepend(d); },
      (k) => { const inks = [...pressNow().inks]; if (k !== null) inks[i] = k || deckInk; reprint(inks); });
    return [row, screenRow(value, i)];
  }).flat();
}

/** Changes the deck's press (`fn(press)`), then prints the open card on it. */
function deckPress(fn, live) {
  st.hooks.setPress(fn, live);
  usePress(pressNow());
  if (isIns()) show(); // its words print in the deck's swatches
  st.press.print(); paint();
}
/** A number field for a deck setting. */
function deckNumber(label, unit, lo, hi, step, get, set) {
  const n = el("input", "enum"); n.type = "number"; n.min = lo; n.max = hi; n.step = step; n.value = get();
  n.setAttribute("aria-label", label); n.title = label;
  n.onchange = () => { const x = Math.min(hi, Math.max(lo, +n.value || 0)); n.value = x; deckPress((p) => set(p, x)); };
  return [n, el("span", "eunit", unit)];
}
/** The deck's passes: ink, screen, ruling, angle and density, each drum. */
function deckPassRows() {
  const p = st.hooks.deck.press, name = (k) => riso.inks[k]?.name ?? k;
  return p.inks.map((ink, i) => {
    const row = el("div", "eselect efont edrum einks"), btn = el("button", "efont-btn", name(ink)), dot = el("span", "dot");
    dot.style.background = riso.inks[ink]?.hex ?? "#000";
    row.append(dot, el("span", null, `pass ${i + 1}`), btn);
    const preview = (k) => { const inks = [...pressNow().inks]; if (k !== null && !st.hooks.valueOf?.(st.target)?.inks?.[i]) inks[i] = k; usePress({ ...pressNow(), inks }); st.press.print(); paint(); };
    dropList(row, btn, `pass ${i + 1} ink`, [[null, INK_NAMES.map((k) => [k, name(k)])]], ink,
      (k) => { deckPress((q) => { q.inks[i] = k; }); renderPanel(); },
      (o, k) => { const d = el("span", "dot"); d.style.background = riso.inks[k]?.hex ?? "#000"; o.prepend(d); }, preview);
    const scr = el("div", "eselect efont einks escreen"), kind = el("button", "efont-btn", p.screens[i]);
    dropList(scr, kind, `pass ${i + 1} screen`, [[null, SCREEN_KINDS.map((k) => [k, k])]], p.screens[i], (k) => { deckPress((q) => { q.screens[i] = k; }); renderPanel(); });
    scr.append(el("span", null, "screen"), kind,
      ...deckNumber(`pass ${i + 1} lines per inch`, "lpi", 6, 80, 1, () => p.drums[i].lpi, (q, x) => { q.drums[i].lpi = Math.round(x); }),
      ...deckNumber(`pass ${i + 1} angle`, "°", -180, 180, 1, () => p.drums[i].angle, (q, x) => { q.drums[i].angle = Math.round(x); }));
    const dens = el("div", "eselect efont einks escreen");
    dens.append(el("span", null, "density"), ...deckNumber(`pass ${i + 1} density`, "", 0, 2, 0.05, () => p.drums[i].density, (q, x) => { q.drums[i].density = x; }));
    return [row, scr, dens];
  }).flat();
}
/** The deck's paper, texture and boil. */
function deckSheetRows() {
  const p = st.hooks.deck.press, out = [];
  const papers = el("div", "epapers");
  for (const name of Object.keys(riso.papers)) {
    const b = el("button", name === p.paper ? "on" : ""), sw = el("span", "sw");
    sw.style.background = `rgb(${riso.papers[name].join(",")})`;
    b.append(sw, el("span", null, name)); b.title = name;
    b.onclick = () => { deckPress((q) => { q.paper = name; }); renderPanel(); };
    papers.append(b);
  }
  out.push(el("div", "sub", "paper"), papers, el("div", "sub", "texture"));
  for (const [k, label] of [["edges", "ragged edges"], ["tooth", "paper tooth"], ["registration", "misregistration"]]) {
    const row = el("label", "eslider"), range = el("input"), num = el("input");
    range.type = "range"; num.type = "number";
    for (const i of [range, num]) Object.assign(i, { min: 0, max: 1, step: 0.05, value: r2(p.texture[k]) });
    const set = (v, live) => deckPress((q) => { q.texture[k] = Math.min(1, Math.max(0, +v)); }, live);
    range.oninput = () => { num.value = range.value; set(range.value, true); };
    range.onchange = () => set(range.value);
    num.onchange = () => { if (num.value !== "") { range.value = num.value; set(num.value); } };
    row.append(el("span", null, label), range, num);
    out.push(row);
  }
  const boil = el("div", "echips");
  boil.append(el("span", null, "boil"));
  for (const b of ["off", "subtle", "full"]) {
    const x = el("button", b === p.texture.boil ? "on" : "", b);
    x.onclick = () => { deckPress((q) => { q.texture.boil = b; }); renderPanel(); };
    boil.append(x);
  }
  out.push(boil, el("p", "hint", "Boil moves the print on the board as people play."));
  return out;
}
// ---- the deck's swatches: named ink mixes, an amount of each pass. Instruction cards' headings and
// blocks print in them. Each shows a still printed on the deck's press.

const CHIP = 26, swatchStills = new Map(); // key → canvas
let chipsWanted = new Map(), chipsPrinting = false;
/** A swatch's still: a square of its inks on the deck's paper, printed on the hidden press. */
function swatchChip(inks) {
  const t = el("span", "eswatch"), press = cardPress(st.hooks.deck, null), k = hash(JSON.stringify([inks, press]));
  t.dataset.k = k;
  if (swatchStills.has(k)) t.append(copyCanvas(swatchStills.get(k)));
  else { chipsWanted.set(k, { inks, press }); printChips(); }
  return t;
}
const copyCanvas = (c) => { const d = document.createElement("canvas"); d.width = c.width; d.height = c.height; d.style.cssText = c.style.cssText; d.getContext("2d").drawImage(c, 0, 0); return d; };
function printChips() {
  if (chipsPrinting) return;
  chipsPrinting = true;
  enqueue(async () => {
    try {
      while (chipsWanted.size) {
        const [k, { inks, press }] = chipsWanted.entries().next().value;
        chipsWanted.delete(k);
        if (!swatchStills.has(k)) {
          setPress(press);
          if (swatchStills.size > 200) swatchStills.clear();
          const art = { schema: "riso-artwork", version: 1, units: "px", items: [{ type: "rect", x: 0, y: 0, w: CARD, h: CARD, inks }] };
          swatchStills.set(k, await printLayer(art, { x: 0, y: 0, w: CARD, h: CARD }, CHIP));
        }
        for (const t of document.querySelectorAll(`.eswatch[data-k="${k}"]`)) t.replaceChildren(copyCanvas(swatchStills.get(k)));
      }
    } finally { chipsPrinting = false; }
  });
}
/** "pass 1 60% · pass 3 100%": what's in a swatch. */
const swatchSays = (inks) => Object.entries(inks).sort().map(([d, a]) => `pass ${+d + 1} ${Math.round(a * 100)}%`).join(" · ") || "no ink";
/** The instruction cards (and their parts) that print in swatch `id`. */
const swatchUses = (id) => st.hooks.deck.instructions.filter((c) => c.headingSwatch === id || c.blocks.some((b) => b.swatch === id)).length;
let openSwatch = null; // the swatch whose amounts show
function swatchSection() {
  const p = st.hooks.deck.press, list = p.swatches ?? [], ink = (i) => riso.inks[p.inks[i]]?.name ?? p.inks[i];
  const rows = list.map((s, at) => {
    const box = el("div", "eswatchbox" + (openSwatch === s.id ? " open" : "")), head = el("div", "eswatchrow");
    const name = el("input", "eswatchname"); name.value = s.name; name.maxLength = LIMITS.name; name.setAttribute("aria-label", "swatch name");
    name.onchange = () => { const v = name.value.trim(); if (v) deckPress((q) => { q.swatches[at].name = v; }); else name.value = s.name; };
    const more = el("button", "eswatchmore", openSwatch === s.id ? "▴" : "▾");
    more.title = more.ariaLabel = openSwatch === s.id ? "hide its amounts" : "its amounts";
    more.onclick = () => { openSwatch = openSwatch === s.id ? null : s.id; renderPanel(); };
    head.append(swatchChip(s.inks), name, el("span", "eswatchsays", swatchSays(s.inks)), more);
    box.append(head);
    if (openSwatch === s.id) {
      for (let i = 0; i < p.inks.length; i++) {
        const row = el("label", "eslider edrum"), dot = el("span", "dot"), range = el("input"), num = el("input");
        dot.style.background = riso.inks[p.inks[i]]?.hex ?? "#000";
        range.type = "range"; num.type = "number";
        for (const x of [range, num]) Object.assign(x, { min: 0, max: 100, step: 5, value: Math.round((s.inks[i] ?? 0) * 100) });
        range.setAttribute("aria-label", `${s.name}: pass ${i + 1}`);
        const set = (v, live) => deckPress((q) => { const a = Math.min(100, Math.max(0, +v || 0)) / 100, w = q.swatches[at]; if (a > 0) w.inks[i] = a; else delete w.inks[i]; }, live);
        range.oninput = () => { num.value = range.value; set(range.value, true); };
        range.onchange = () => { set(range.value); renderPanel(); };
        num.onchange = () => { range.value = num.value; set(num.value); renderPanel(); };
        row.title = `pass ${i + 1}: ${ink(i)}`;
        row.append(dot, el("span", null, `pass ${i + 1}`), range, num);
        box.append(row);
      }
      const uses = swatchUses(s.id);
      const del = smallButton("delete swatch", uses ? `${uses} instruction card${uses > 1 ? "s" : ""} print in it: they go back to the default` : "delete this swatch", () => {
        if (!del.classList.contains("sure")) { del.classList.add("sure"); del.textContent = uses ? `delete it? ${uses} card${uses > 1 ? "s" : ""} go back to the default` : "delete it?"; return; }
        openSwatch = null;
        deckPress((q) => { q.swatches.splice(at, 1); });
        renderPanel();
      });
      const r = el("div", "erow"); r.append(del); box.append(r);
    }
    return box;
  });
  const add = smallButton("+ swatch", "a new swatch", () => {
    const id = "s" + Date.now().toString(36);
    openSwatch = id;
    deckPress((q) => { (q.swatches ??= []).push({ id, name: `swatch ${list.length + 1}`, inks: { 0: 1 } }); });
    renderPanel();
  }, list.length >= LIMITS.swatches);
  const r = el("div", "erow"); r.append(add);
  return section("swatches · the deck", el("p", "hint", "Named mixes of the deck's inks. Instruction cards' headings and text print in them: a change here changes every card that uses it."), rows, r);
}

function pressTab() {
  const value = st.hooks.valueOf?.(st.target);
  if (!value) return [section("the deck · every card",
    el("p", "hint", "The cover and instruction cards print in the deck's inks, so these are the deck's: changing them changes every card. A value card with inks or screens of its own keeps those."),
    deckPassRows(), deckSheetRows()), swatchSection()];
  const toCover = el("button", "t", "the deck's inks: on the cover ›");
  toCover.onclick = () => { st.tab = "press"; go("cover"); };
  return [
    section("this card", el("p", "hint", "Only this card. “deck's” prints in the deck's ink or screen for that pass."), ownInkRows(value)),
    section("the deck · every card", el("p", "hint", "Paper and texture are the deck's: changing them here changes every card."), deckSheetRows(),
      el("p", "hint", "The deck's own inks and screens are set on the cover or an instruction card."), (() => { const r = el("div", "erow"); r.append(toCover); return r; })()),
    swatchSection(),
  ];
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
    b.onclick = () => edit((c) => E.align(c, st.sel, how, st.withCard, visualBox));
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
  // Spread out evenly: three or more between the outermost two; with the card, across all of it.
  const withCard = n > 1 && st.withCard;
  if (n > 2 || withCard) {
    const spread = el("div", "eicons");
    for (const [across, glyph, label] of [[true, "↔", "spread out evenly across"], [false, "↕", "spread out evenly down"]]) {
      const b = el("button", null, glyph); b.title = b.ariaLabel = label + (withCard ? ", over the whole card" : "");
      b.onclick = () => edit((c) => E.spread(c, st.sel, across, visualBox, withCard));
      spread.append(b);
    }
    out.push(el("div", "sub", withCard ? "spread out evenly over the card" : "spread out evenly"), spread);
  }
  const mirror = el("div", "eicons");
  for (const [across, glyph, label] of [[true, "⇋", "mirror left to right (⇧H)"], [false, "⇵", "mirror top to bottom (⇧V)"]]) {
    const b = el("button", null, glyph); b.title = b.ariaLabel = label;
    b.onclick = () => doMirror(across);
    mirror.append(b);
  }
  out.push(el("div", "sub", "mirror"), mirror);
  out.push(el("div", "sub", "order"), chips([["toBack", "to back"], ["back", "back"], ["front", "front"], ["toFront", "to front"]], (v) => order(v)));
  const g = n === 1 && objs[0].type === "group", more = [];
  if (n > 1 && sameList) more.push(["group", "group"]);
  if (g) more.push(["ungroup", "ungroup"]);
  more.push(["duplicate", "duplicate"], ["delete", "delete"]);
  out.push(el("div", "sub", ""), chips(more, (v) => ({ group: doGroup, ungroup: doUngroup, duplicate, delete: doDelete })[v]()));
  return section("arrange", out);
}
function doMirror(across) { if (st.sel.length) edit((c) => E.mirror(c, st.sel, across)); }
function order(where) { let paths; edit((c) => { paths = E.reorder(c, st.sel, where); }); select(paths); }
function doGroup() { if (st.sel.length < 2) return; let p; edit((c) => { p = E.group(c, st.sel); }); if (p) select([p]); }
function doUngroup() { if (st.sel.length !== 1) return; let ps; edit((c) => { ps = E.ungroup(c, st.sel[0]); }); select(ps); }

// ---- a layer's thumbnail: the layer alone, printed on the maker's hidden press in the card's inks and
// screens, fitted to a small square. Kept until the layer (or the press) changes; the missing ones print
// one after another, and each goes into its row when it's done.
const THUMB = 36, thumbs = new Map(); // key → canvas
let thumbsWanted = new Map(); // key → { art, box }: to print
const hash = (t) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + t.length; };
/** The card with only the layer at `path` in it (and the groups it's in), its own edge left off. */
function layerAlone(card, path) {
  const c = structuredClone(card), root = c.items[0];
  delete root.border;
  c.items = [root];
  let node = root;
  for (const i of path.slice(1)) { const child = node.items[i]; node.items = [child]; node = child; }
  // Paper (a knockout) prints as nothing on its own: over a faint wash of the first ink, it shows.
  const paperOnly = (o) => (o.type === "group" ? (o.items ?? []).every(paperOnly) : o.knockout === true || o.swatch === "paper");
  if (paperOnly(node)) root.items.unshift({ type: "rect", x: -CARD, y: -CARD, w: 3 * CARD, h: 3 * CARD, inks: { 0: 0.35 } });
  return c;
}
/** Where the layer at `path` prints on the card, in card units, or null. A group's: round its layers. */
function layerBox(path) {
  const o = E.at(st.cur, path);
  if (o?.type === "group") {
    const bs = (o.items ?? []).map((_, i) => layerBox([...path, i])).filter(Boolean);
    if (!bs.length) return null;
    const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
    return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
  }
  let cs;
  try { cs = st.art.bounds(st.placed, path)?.corners; } catch { return null; }
  if (!cs) return null;
  const k = 96 / 25.4 / st.fit, xs = cs.map((q) => (q[0] ?? q.x) * k), ys = cs.map((q) => (q[1] ?? q.y) * k); // the sheet's mm, the card at its corner
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function layerThumb(path) {
  const t = el("span", "lthumb"), box = st.placed && layerBox(path);
  if (!box) return t;
  const art = layerAlone(st.cur, path), k = hash(JSON.stringify([art, pressNow(), Object.values(box).map(Math.round)]));
  t.dataset.k = k;
  if (thumbs.has(k)) t.append(thumbs.get(k));
  else { thumbsWanted.set(k, { art, box }); printThumbs(); }
  return t;
}
let thumbsPrinting = false;
function printThumbs() {
  if (thumbsPrinting) return;
  thumbsPrinting = true;
  enqueue(async () => {
    try {
      while (thumbsWanted.size) {
        const [k, { art, box }] = thumbsWanted.entries().next().value;
        thumbsWanted.delete(k);
        if (thumbs.has(k)) continue;
        setPress(pressNow());
        if (thumbs.size > 300) thumbs.clear(); // stills of earlier edits
        thumbs.set(k, await printLayer(art, box, THUMB));
        $("e-panel").querySelector(`.lthumb[data-k="${k}"]`)?.replaceChildren(thumbs.get(k));
      }
    } finally { thumbsPrinting = false; }
  });
}
function layersTab() {
  thumbsWanted = new Map(); // only this list's: a list redrawn before they printed wants its own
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
    row.append(eye, layerThumb(path), name);
    const parent = E.at(st.cur, path.slice(0, -1));
    if (E.MASKABLE.has(o.type) && parent?.type === "group") {
      const m = el("button", "mask", "◐");
      m.title = m.ariaLabel = "make this the group's mask";
      m.onclick = (e) => { e.stopPropagation(); edit((c) => E.makeMask(c, path)); select([path.slice(0, -1)]); };
      row.append(m);
    }
    row.append(del);
    row.dataset.path = key(path);
    name.title = "double-click to rename";
    name.ondblclick = (e) => { e.stopPropagation(); renameLayer(name, path); };
    row.onpointerdown = (e) => layerDown(e, path);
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
  return [el("p", "hint", "Top of the list prints on top: drag a layer to move it, double-click its name to rename it. ◐ on a box, oval or triangle in a group makes it the group's mask: only what's inside it prints. Hiding is only while you edit."), list, tools];
}
/** Renames a layer in place: Enter or leaving the field keeps it, Escape doesn't. */
function renameLayer(span, path) {
  const o = E.at(st.cur, path), input = el("input", "lrename");
  input.value = o.name ?? ""; input.placeholder = labelOf({ ...o, name: undefined }); input.maxLength = 60;
  span.replaceWith(input);
  input.focus(); input.select();
  let done = false;
  const finish = (keepIt) => {
    if (done) return;
    done = true;
    if (keepIt && (input.value.trim() || "") !== (o.name ?? "")) edit((c) => E.rename(E.at(c, path), input.value));
    else renderPanel();
  };
  input.onkeydown = (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); finish(false); } };
  input.onblur = () => finish(true);
  input.onpointerdown = (e) => e.stopPropagation();
}

/** A row pressed: a click picks it (shift adds); a drag moves it (or the selection it's in) to
 *  where it's let go, between two rows. */
let layerDrag = null;
function layerDown(e, path) {
  if (e.button !== 0 || e.target.closest("button, input")) return;
  const rows = $("e-panel").querySelector(".elayers");
  layerDrag = { path, y0: e.clientY, dragging: false, shift: e.shiftKey, target: null };
  const moveRow = (ev) => {
    if (!layerDrag) return;
    if (!layerDrag.dragging && Math.abs(ev.clientY - layerDrag.y0) < 5) return;
    layerDrag.dragging = true;
    rows.classList.add("dragging");
    for (const r of rows.querySelectorAll(".drop-above, .drop-below")) r.classList.remove("drop-above", "drop-below");
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".elayer:not(.maskrow)");
    if (!over || !rows.contains(over)) { layerDrag.target = null; return; }
    const r = over.getBoundingClientRect(), above = ev.clientY < r.top + r.height / 2;
    over.classList.add(above ? "drop-above" : "drop-below");
    layerDrag.target = { path: over.dataset.path.split(".").map(Number), above };
  };
  const upRow = () => {
    removeEventListener("pointermove", moveRow); removeEventListener("pointerup", upRow);
    const d = layerDrag;
    layerDrag = null;
    rows.classList.remove("dragging");
    if (!d.dragging) { st.scope = path.length > 2 ? path.slice(0, -1) : null; select([path], d.shift); return; }
    if (!d.target) { renderPanel(); return; }
    const moving = inSel(path) && st.sel.length ? st.sel : [path];
    const tp = d.target.path, parent = tp.slice(0, -1), i = tp[tp.length - 1];
    // The list prints bottom first, and the layers list shows the top first: above a row is after it.
    let paths = [];
    edit((c) => { paths = E.moveTo(c, moving, parent, d.target.above ? i + 1 : i); });
    st.scope = parent.length > 1 ? parent : null;
    select(paths);
  };
  addEventListener("pointermove", moveRow); addEventListener("pointerup", upRow);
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
  if (e.key === " ") { if (!space) { space = true; $("e-over").classList.add("pan"); } e.preventDefault(); return; }
  if (mod && (e.key === "=" || e.key === "+")) { zoomAt(1.25); e.preventDefault(); return; }
  if (mod && e.key === "-") { zoomAt(0.8); e.preventDefault(); return; }
  if (mod && e.key === "0") { fitView(); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "z") { undo(e.shiftKey); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "y") { undo(true); e.preventDefault(); return; }
  if (isIns()) { // words, not objects: only moving between cards
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { step(e.key === "ArrowLeft" ? -1 : 1); e.preventDefault(); }
    return;
  }
  if (e.key === "Enter" && st.sel.length === 1 && E.at(st.cur, st.sel[0])?.type === "text") { startTyping(st.sel[0]); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "g") { e.shiftKey ? doUngroup() : doGroup(); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "d" && st.sel.length) { duplicate(); e.preventDefault(); return; }
  if (mod && (e.key.toLowerCase() === "c" || e.key.toLowerCase() === "x") && st.sel.length) { copy(e.key.toLowerCase() === "x"); e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === "v" && clip) { paste(); e.preventDefault(); return; }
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
  if (!mod && e.shiftKey && st.sel.length && (e.key === "H" || e.key === "V")) { doMirror(e.key === "H"); e.preventDefault(); return; }
  if (!mod) {
    const tool = { v: "select", t: "text", b: "rect", o: "ellipse", y: "triangle", l: "line" }[e.key.toLowerCase()];
    if (tool) { setTool(tool); e.preventDefault(); }
  }
}
/** Copied objects, to paste on this card or another (in this deck or another): they stay while the
 *  maker is open. { objs, swatches, from: the card they came from, n: pastes onto it so far }. */
let clip = null;
function copy(cut) {
  const objs = selObjs();
  if (!objs.length) return;
  clip = { objs: structuredClone(objs), swatches: structuredClone(st.cur.swatches ?? {}), from: st.target, deck: st.hooks.deck, n: 0 };
  if (cut) { clip.from = null; doDelete(); }
  status(cut ? `cut ${objs.length === 1 ? "1 object" : objs.length + " objects"}: paste it on any card` : `copied ${objs.length === 1 ? "1 object" : objs.length + " objects"}: paste it on any card`);
}
function paste() {
  // Onto another card: in the same place. Onto the card they came from: a little down and right.
  const same = clip.from === st.target && clip.deck === st.hooks.deck, offset = same ? 10 * ++clip.n : 0;
  let paths = [];
  edit((c) => { paths = E.paste(c, clip.objs, clip.swatches, offset); });
  st.scope = null;
  select(paths);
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

// ---- an instruction card: its blocks, its tips, the card itself ---------------------------------

/** Rows for a field of words: enough for its lines, wrapped at about 34 letters, up to 10. */
const rowsFor = (t) => Math.max(2, Math.min(10, t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 34)), 0)));
const swap = (list, i, j) => { if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]]; };
const blockText = (b) => (b.type === "list" ? b.items.map((t) => "• " + t).join("\n") : b.text);
function smallButton(label, title, fn, disabled = false) {
  const b = el("button", "t", label);
  b.title = title; b.setAttribute("aria-label", title); b.disabled = disabled; b.onclick = fn;
  return b;
}
// The panel's one toolbar acts on what the cursor was last in: the heading, or one block (st.insAt).
const ALIGN_ICONS = {
  left: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M3 4.5h12M3 8h8M3 11.5h11M3 15h6"/></svg>',
  center: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M3 4.5h12M5 8h8M3.5 11.5h11M6 15h6"/></svg>',
  right: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M3 4.5h12M7 8h8M4 11.5h11M9 15h6"/></svg>',
};
const PLACE_ICONS = {
  top: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><rect x="3" y="2.5" width="12" height="13" rx="1"/><path d="M6 6h6M6 8.5h4"/></svg>',
  center: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><rect x="3" y="2.5" width="12" height="13" rx="1"/><path d="M6 8h6M6 10.5h4"/></svg>',
  bottom: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><rect x="3" y="2.5" width="12" height="13" rx="1"/><path d="M6 10h6M6 12.5h4"/></svg>',
};
const insArtMemo = { key: "", val: null };
/** The card's artwork as laid out now, with its blocks' boxes (kept until the card changes). */
function insArt() {
  const sw = st.hooks.deck.press.swatches, k = insN() + "|" + JSON.stringify(st.cur) + JSON.stringify(sw);
  if (insArtMemo.key !== k) Object.assign(insArtMemo, { key: k, val: instructionCards.art(st.cur, insN() + 1, sw) });
  return insArtMemo.val;
}
/** The note that the words don't fit, shown as they're typed. */
function syncOver() { const n = $("e-panel").querySelector(".eover"); if (n) n.hidden = !insArt().over; }
/** The heading or block the toolbar acts on: kept to one that's there. */
function insAt() {
  const n = st.cur.blocks.length;
  if (st.insAt !== "heading" && !(st.insAt < n)) st.insAt = n ? n - 1 : "heading";
  return st.insAt;
}
/** The field (heading or block) the toolbar acts on. */
const atField = () => $("e-panel").querySelector(insAt() === "heading" ? "input.eheading" : `textarea[data-block="${st.insAt}"]`);
/** The toolbar now acts on `at`: marked in the panel and on the card. */
function setAt(at) {
  if (st.insAt === at) return;
  st.insAt = at;
  const box = $("e-panel");
  for (const e of box.querySelectorAll(".eat")) e.classList.toggle("cur", e.dataset.at === String(at));
  box.querySelector(".etools")?.replaceWith(insTools());
  overlay();
}
/** A change from the toolbar: the field keeps the cursor, and its selection. */
function fromTools(fn) {
  const f = atField(), s = f?.selectionStart, e = f?.selectionEnd;
  edit(fn);
  const g = atField();
  if (g) { g.focus(); if (s != null) g.setSelectionRange(s, e); }
  syncTools();
}
/** The selected letters in the current block: [start, end), or null. */
function atRange() {
  const f = atField();
  return f && st.insAt !== "heading" ? [f.selectionStart, f.selectionEnd] : null;
}
/** B and I show whether the selected words (or the letters either side of the cursor) are bold, italic. */
function syncTools() {
  const bar = $("e-panel").querySelector(".etools"), r = atRange(), b = st.cur.blocks[st.insAt];
  if (!bar || !r || !b) return;
  for (const k of ["bold", "italic"]) {
    const ranges = b[k] ?? [], [s, e] = r;
    const on = s < e ? M.covers(ranges, s, e) : ranges.some(([x, y]) => x < s && s < y);
    bar.querySelector(`button[data-mark="${k}"]`)?.classList.toggle("on", on);
  }
}
function markWords(k) {
  const r = atRange();
  const own = st.cur.blocks[st.insAt]?.font;
  if (own === "heading") return status("Zorzal lines print bold and italic already.");
  if (own === "display") return status("Meringue lines have no bold or italic.");
  if (!r || r[0] === r[1]) return status(`Select words in the block first, then make them ${k}.`);
  fromTools((c) => { const b = c.blocks[st.insAt]; b[k] = M.toggle(b[k] ?? [], r[0], r[1]); if (!b[k].length) delete b[k]; });
}
function insTools() {
  const head = insAt() === "heading", bar = el("div", "etools");
  const field = head ? { size: "headingSize", align: "headingAlign" } : { size: "size", align: "align", space: "space", font: "font" };
  const target = (c) => (head ? c : c.blocks[st.insAt]);
  const row = (label, k, names, labels, icons) => {
    const r = el("div", "echips" + (icons ? " icons" : "")), now = target(st.cur)?.[field[k]] ?? names[0];
    r.append(el("span", null, label));
    names.forEach((v, i) => {
      const b = el("button", v === now ? "on" : null);
      if (icons) { b.innerHTML = icons[v]; b.title = b.ariaLabel = `${label}: ${labels[i]}`; } else b.textContent = labels[i];
      b.addEventListener("pointerdown", (e) => e.preventDefault()); // the field keeps the cursor
      b.onclick = () => fromTools((c) => { const o = target(c); if (v === names[0]) delete o[field[k]]; else o[field[k]] = v; });
      r.append(b);
    });
    return r;
  };
  // names in display order, the default first in SIZES etc.: shown small → large.
  bar.append(el("div", "sub", head ? "the heading" : `block ${st.insAt + 1}`));
  const sizeRow = row("size", "size", ["normal", "xsmall", "small", "large"], ["M", "XS", "S", "L"]);
  sizeRow.append(...[2, 3, 1, 4].map((i) => sizeRow.children[i])); // XS S M L
  bar.append(sizeRow, row("align", "align", ["left", "center", "right"], ["left", "centre", "right"], ALIGN_ICONS), swatchMenu(head, target));
  const own = !head && st.cur.blocks[st.insAt]?.font, zorzal = own === "heading";
  if (!head) bar.append(row("font", "font", ["text", "heading", "display"], ["Sato", "Zorzal", "Meringue"]));
  if (!head) {
    const sp = row("space above", "space", ["normal", "none", "small", "large"], ["M", "–", "S", "L"]);
    sp.append(...[2, 3, 1, 4].map((i) => sp.children[i])); // – S M L
    const words = el("div", "echips");
    words.append(el("span", null, "words"));
    for (const [k, label, title, fn] of [["bold", "B", "bold (⌘B)", () => markWords("bold")], ["italic", "I", "italic (⌘I)", () => markWords("italic")], ["tip", "+ tip", "a tip on the selected words", addTip], ["link", "+ link", "a link on the selected words", addLink]]) {
      const b = el("button", "m-" + k, label);
      b.dataset.mark = k; b.title = title;
      if ((zorzal || own === "display") && (k === "bold" || k === "italic")) { b.disabled = true; b.title = zorzal ? "Zorzal lines print bold and italic already" : "Meringue lines have no bold or italic"; }
      b.addEventListener("pointerdown", (e) => e.preventDefault()); // the selection stays
      b.onclick = fn;
      if (k === "tip") b.disabled = st.cur.tips.length >= LIMITS.tips;
      if (k === "link") b.disabled = (st.cur.links ?? []).length >= LIMITS.links;
      words.append(b);
    }
    bar.append(sp, words);
  }
  queueMicrotask(syncTools);
  return bar;
}

/** The swatch the heading or a block prints in: the deck's swatches, each with its still; none chosen,
 *  the default ("heading" for the heading and a block in a heading font, "body" for other text). */
function swatchMenu(head, target) {
  const sw = st.hooks.deck.press.swatches ?? [], key = head ? "headingSwatch" : "swatch";
  const o = target(st.cur), dflt = head || o?.font === "heading" ? "heading" : "body";
  const named = (id) => sw.find((s) => s.id === id);
  const now = named(o?.[key]) ? o[key] : "", shown = named(now || dflt);
  const row = el("div", "eselect efont eswatchpick"), btn = el("button", "efont-btn", now ? named(now).name : `default (${shown?.name ?? dflt})`);
  row.append(el("span", null, "colour"), swatchChip(shown?.inks ?? (dflt === "heading" ? { 0: 1 } : { 1: 1 })), btn);
  btn.addEventListener("pointerdown", (e) => e.preventDefault()); // the field keeps the cursor
  dropList(row, btn, head ? "heading colour" : "block colour", [[null, [["", `default (${shown?.name ?? dflt})`], ...sw.map((s) => [s.id, s.name])]]], now,
    (id) => fromTools((c) => { const t = target(c); if (id) t[key] = id; else delete t[key]; }),
    (opt, id) => opt.prepend(swatchChip(named(id || dflt)?.inks ?? {})));
  return row;
}

function insPanel() {
  const c = st.cur, n = insN(), out = [], at = insAt();

  // Its heading: in place of the card's number.
  const heading = el("input", "eheading");
  heading.type = "text"; heading.value = c.heading ?? ""; heading.maxLength = LIMITS.name;
  // With none, the card's number prints; but not on a card with its own Zorzal lines.
  heading.placeholder = c.blocks.some((b) => b.font === "heading") ? "none" : String(n + 1); heading.setAttribute("aria-label", "Heading");
  heading.oninput = () => edit((c) => { if (heading.value) c.heading = heading.value; else delete c.heading; }, true);
  heading.addEventListener("input", syncOver);
  heading.onchange = () => settle();
  heading.onfocus = () => setAt("heading");
  const headBox = el("div", "eat" + (at === "heading" ? " cur" : ""));
  headBox.dataset.at = "heading";
  headBox.append(el("div", "sub", "heading"), heading);

  // Its blocks: text, or a list (one item a line).
  const blocks = c.blocks.map((b, i) => {
    const box = el("div", "eblock eat" + (at === i ? " cur" : "")), head = el("div", "eblockhead"), btns = el("span", "eblockbtns");
    box.dataset.at = i;
    head.append(el("span", "sub", b.type === "list" ? "list" : "text"), btns);
    btns.append(
      smallButton("↑", "move up", () => { st.insAt = i - 1; edit((c) => swap(c.blocks, i, i - 1)); }, i === 0),
      smallButton("↓", "move down", () => { st.insAt = i + 1; edit((c) => swap(c.blocks, i, i + 1)); }, i === c.blocks.length - 1),
      smallButton("×", "delete this block", () => edit((c) => c.blocks.splice(i, 1))),
    );
    const area = el("textarea");
    area.dataset.block = i;
    area.value = b.type === "list" ? b.items.join("\n") : b.text;
    area.rows = rowsFor(area.value);
    area.maxLength = LIMITS.text;
    area.placeholder = b.type === "list" ? "one item a line" : "what to do";
    area.onfocus = () => setAt(i);
    area.oninput = () => edit((c) => {
      const blk = c.blocks[i], before = blk.type === "list" ? blk.items.join("\n") : blk.text;
      if (blk.type === "list") blk.items = area.value.split("\n").slice(0, LIMITS.listItems);
      else blk.text = area.value;
      const after = blk.type === "list" ? blk.items.join("\n") : blk.text;
      for (const k of ["bold", "italic"]) if (blk[k]) { blk[k] = M.follow(blk[k], before, after); if (!blk[k].length) delete blk[k]; }
    }, true);
    area.addEventListener("input", syncOver);
    area.onchange = () => settle();
    area.addEventListener("keydown", (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = { b: "bold", i: "italic" }[e.key.toLowerCase()];
      if (k) { e.preventDefault(); e.stopPropagation(); markWords(k); }
    });
    box.append(head, area);
    return box;
  });
  const full = c.blocks.length >= LIMITS.blocks;
  const adds = el("div", "erow");
  adds.append(
    smallButton("+ text", "add a block of text", () => { st.insAt = c.blocks.length; edit((c) => c.blocks.push({ type: "text", text: "" })); atField()?.focus(); }, full),
    smallButton("+ list", "add a list", () => { st.insAt = c.blocks.length; edit((c) => c.blocks.push({ type: "list", items: [""] })); atField()?.focus(); }, full),
  );
  const over = el("div", "hint eover", "There's more here than fits on the card, even made smaller: the end runs off. Take some words out, or put them on a new card.");
  over.hidden = !insArt().over;
  out.push(section(`instruction card ${n + 1}`, headBox, insTools(), blocks, adds, over));

  // Its tips: words on the card that open a note.
  const all = c.blocks.map(blockText).join("\n");
  const tips = c.tips.map((t, i) => {
    const box = el("div", "etip"), head = el("div", "eblockhead");
    head.append(el("span", "ephrase", `“${t.phrase}”`), smallButton("×", "delete this tip", () => edit((c) => c.tips.splice(i, 1))));
    box.append(head);
    if (!all.includes(t.phrase)) box.append(el("div", "hint", "These words aren't on the card any more, so the tip doesn't show."));
    const area = el("textarea");
    area.dataset.tip = i;
    area.value = t.text;
    area.rows = rowsFor(area.value);
    area.maxLength = LIMITS.text;
    area.placeholder = "what the tip says";
    area.oninput = () => edit((c) => { c.tips[i].text = area.value; }, true);
    area.onchange = () => settle();
    box.append(area);
    return box;
  });
  out.push(section("tips", c.tips.length ? null : el("div", "hint", "Select words in a block, then + tip: on the board, they're underlined and open it."), tips));

  // Its links: words on the card that go to a page.
  const links = (c.links ?? []).map((l, i) => {
    const box = el("div", "etip"), head = el("div", "eblockhead");
    head.append(el("span", "ephrase", `“${l.phrase}”`), smallButton("×", "delete this link", () => edit((c) => { c.links.splice(i, 1); if (!c.links.length) delete c.links; })));
    box.append(head);
    if (!all.includes(l.phrase)) box.append(el("div", "hint", "These words aren't on the card any more, so the link doesn't show."));
    const url = el("input", "eurl"), note = el("div", "hint");
    url.type = "url"; url.dataset.link = i; url.value = l.url; url.maxLength = LIMITS.url;
    url.placeholder = "https://… or /make"; url.setAttribute("aria-label", "Where the link goes");
    const check = () => { note.hidden = !url.value || linkOk(url.value.trim()); note.textContent = "An https:// address, or a page of this site starting with / (like /make)."; };
    url.oninput = () => { edit((c) => { c.links[i].url = url.value.trim(); }, true); check(); };
    url.onchange = () => settle();
    check();
    box.append(url, note);
    return box;
  });
  out.push(section("links", c.links?.length ? el("div", "hint", "On the board, a link to another site asks before it opens.") : el("div", "hint", "Select words in a block, then + link: on the board, they open the page."), links));

  // The card: where its words sit, a new one, its place, removing it.
  const place = el("div", "echips icons");
  place.append(el("span", null, "words sit"));
  for (const [v, label] of [["top", "at the top"], ["center", "in the middle"], ["bottom", "at the bottom"]]) {
    const b = el("button", (c.place ?? "top") === v ? "on" : null);
    b.innerHTML = PLACE_ICONS[v]; b.title = b.ariaLabel = `words sit ${label}`;
    b.onclick = () => edit((c) => { if (v === "top") delete c.place; else c.place = v; });
    place.append(b);
  }
  const count = st.hooks.targets().filter((t) => t.startsWith("ins:")).length;
  const row = el("div", "erow");
  const del = smallButton("delete card", "delete this instruction card", () => {
    if (!del.classList.contains("sure")) { del.classList.add("sure"); del.textContent = "delete it?"; return; }
    deckChange(() => st.hooks.removeInstruction(n));
  });
  row.append(
    smallButton("‹ earlier", "move this card earlier", () => deckChange(() => st.hooks.moveInstruction(n, -1)), n === 0),
    smallButton("later ›", "move this card later", () => deckChange(() => st.hooks.moveInstruction(n, 1)), n === count - 1),
    del,
  );
  out.push(section("card", place, row, smallButton("+ new card after this one", "a new instruction card after this one", () => deckChange(() => st.hooks.addInstruction(n)), count >= LIMITS.instructions)));
  return out;
}
/** A link on the words selected in one of the card's blocks: its address is typed next. */
function addLink() {
  const a = document.activeElement;
  const words = a?.dataset?.block != null ? a.value.slice(a.selectionStart, a.selectionEnd).trim() : "";
  if (!words) return status("Select words in the card's text first, then add a link.");
  if (words.includes("\n")) return status("A link goes on words in one line.");
  if (words.length > LIMITS.name) return status(`A link goes on a few words: up to ${LIMITS.name} letters.`);
  const had = (st.cur.links ?? []).findIndex((l) => l.phrase === words);
  if (had < 0) edit((c) => { (c.links ??= []).push({ phrase: words, url: "" }); });
  const i = had < 0 ? st.cur.links.length - 1 : had;
  $("e-panel").querySelector(`input[data-link="${i}"]`)?.focus();
}
/** A tip on the words selected in one of the card's blocks. */
function addTip() {
  const a = document.activeElement;
  const words = a?.dataset?.block != null ? a.value.slice(a.selectionStart, a.selectionEnd).trim() : "";
  if (!words) return status("Select words in the card's text first, then add a tip.");
  if (words.includes("\n")) return status("A tip goes on words in one line.");
  if (words.length > LIMITS.name) return status(`A tip goes on a few words: up to ${LIMITS.name} letters.`);
  const had = st.cur.tips.findIndex((t) => t.phrase === words);
  if (had < 0) edit((c) => c.tips.push({ phrase: words, text: "" }));
  const i = had < 0 ? st.cur.tips.length - 1 : had;
  $("e-panel").querySelector(`textarea[data-tip="${i}"]`)?.focus();
}
/** A card dragged along the strip, from place to place among the ones that move. Instruction cards
 *  are known by their place, so the card being edited, and each card's undo, follow theirs. */
function reorderStrip(intro, from, to) {
  settle();
  st.hooks.reorder(intro ? "ins" : "values", from, to);
  if (intro) {
    const at = (k) => (k === from ? to : from < k && k <= to ? k - 1 : to <= k && k < from ? k + 1 : k);
    const hist = new Map();
    for (const [t, h] of st.history) hist.set(t.startsWith("ins:") ? "ins:" + at(+t.slice(4)) : t, h);
    st.history = hist;
    if (isIns()) { st.target = "ins:" + at(insN()); show(); renderPanel(); }
  }
  renderTop(); renderStrip();
}
/** A change to the deck's instruction cards (a new one, moved, removed): where to go after it. */
function deckChange(fn) {
  settle();
  const to = fn();
  for (const t of [...st.history.keys()]) if (t.startsWith("ins:")) st.history.delete(t); // their places changed
  if (to) go(to);
  renderStrip();
}

// ---- the font menu ---------------------------------------------------------------------------------

/** The font menu: a button in the font it names, opening a list of every font, by kind, each in its own
 *  face. Arrow keys move through it, Enter picks, Escape closes, typing a letter jumps to the fonts
 *  starting with it. */
function fontPicker(c, paths, v) {
  const row = el("div", "eselect efont"), btn = el("button", "efont-btn", v);
  btn.style.fontFamily = `"${v}"`;
  row.append(el("span", null, c.label), btn);
  dropList(row, btn, c.label, c.groups.map(([kind, fonts]) => [kind, fonts.map((f) => [f, f])]), v,
    (f) => { if (f !== v) setOn(c, paths, f); },
    (o, f) => { o.style.fontFamily = `"${f}"`; });
  return row;
}
/** A list that drops from `btn` in `row`: groups of [value, text] under a heading (null: none), the
 *  current one marked. `look(option, value)` dresses an option; `preview(value)` is called as one is
 *  hovered or arrowed to, and with null when the list closes without a pick. Keys: arrows, a letter,
 *  Escape. */
function dropList(row, btn, label, groups, current, pick, look, preview) {
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
  let list = null;
  const opts = () => [...list.querySelectorAll("[role=option]")];
  const shut = (refocus, picked) => {
    if (!list) return;
    list.remove(); list = null; btn.setAttribute("aria-expanded", "false");
    removeEventListener("pointerdown", outside, true);
    if (!picked) preview?.(null);
    if (refocus) btn.focus();
  };
  const outside = (e) => { if (!row.contains(e.target)) shut(false); };
  btn.onclick = () => {
    if (list) return shut(true);
    list = el("div", "efont-list");
    list.setAttribute("role", "listbox"); list.setAttribute("aria-label", label);
    for (const [kind, items] of groups) {
      if (kind) list.append(el("div", "caps", kind));
      for (const [value, text] of items) {
        const o = el("button", "efont-opt" + (value === current ? " on" : ""), text);
        o.type = "button"; look?.(o, value);
        o.setAttribute("role", "option"); o.setAttribute("aria-selected", String(value === current));
        o.onclick = () => { shut(false, true); pick(value); };
        if (preview) { o.onpointerenter = o.onfocus = () => preview(value); }
        list.append(o);
      }
    }
    if (preview) list.onpointerleave = () => preview(null);
    list.onkeydown = (e) => {
      e.stopPropagation(); // the menu's keys aren't the editor's shortcuts
      const all = opts(), i = all.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); all[Math.max(0, Math.min(all.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus(); }
      else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); shut(true); }
      else if (/^[a-z]$/i.test(e.key)) {
        const from = all.slice(i + 1).concat(all.slice(0, i + 1));
        from.find((o) => o.textContent.toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
      }
    };
    row.append(list);
    btn.setAttribute("aria-expanded", "true");
    addEventListener("pointerdown", outside, true);
    const on = list.querySelector(".on") ?? opts()[0];
    on.scrollIntoView({ block: "center" }); on.focus({ preventScroll: true });
  };
}

// ---- tooltips: the editor's own, quicker than the browser's ------------------------------------

let tipTimer = 0;
function tipOver(e) {
  const t = e.target.closest?.("[title], [data-tip]");
  if (!t || !$("editor").contains(t)) return;
  if (t.title) { t.dataset.tip = t.title; t.removeAttribute("title"); } // no browser tooltip as well
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    const tip = $("e-tip"), r = t.getBoundingClientRect();
    tip.textContent = t.dataset.tip;
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = r.left + r.width / 2 - w / 2, y = r.bottom + 8;
    if (y + h > innerHeight - 8) y = r.top - h - 8;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + "px";
    tip.style.top = y + "px";
  }, 250);
}
function tipOut(e) {
  const t = e.target.closest?.("[data-tip]");
  if (t && t.contains(e.relatedTarget)) return;
  clearTimeout(tipTimer);
  $("e-tip").hidden = true;
}

// ---- wiring -------------------------------------------------------------------------------------

export function wireEditor() {
  // Leaving the page mid-typing: the change is kept, and saved now.
  addEventListener("pagehide", () => { if (st.target) { settle(); st.hooks.flush?.(); } });
  document.addEventListener("selectionchange", () => { if (isIns()) syncTools(); });
  const ov = $("e-over");
  ov.addEventListener("pointerdown", down);
  ov.addEventListener("pointermove", move);
  ov.addEventListener("pointerup", up);
  ov.addEventListener("pointercancel", up);
  ov.addEventListener("pointerleave", () => { if (!drag && hover) { hover = null; overlay(); } });
  ov.addEventListener("dblclick", dbl);
  addEventListener("keydown", keydown);
  $("editor").addEventListener("pointerover", tipOver);
  $("editor").addEventListener("pointerout", tipOut);
  $("editor").addEventListener("pointerdown", () => { clearTimeout(tipTimer); $("e-tip").hidden = true; });
  addEventListener("keyup", (e) => { if (e.key === " ") { space = false; $("e-over").classList.remove("pan"); } });
  $("e-stage").addEventListener("wheel", onWheel, { passive: false });
  $("e-zoom").onclick = fitView;
  let resizing = 0;
  addEventListener("resize", () => { clearTimeout(resizing); resizing = setTimeout(async () => { if (editorOpen()) { await ensurePress(); fitView(); show(); } }, 200); });
  $("e-back").onclick = (e) => { e.preventDefault(); close(); };
  $("e-prev").onclick = () => step(-1);
  $("e-next").onclick = () => step(1);
  $("e-undo").onclick = () => undo(false);
  $("e-redo").onclick = () => undo(true);
  for (const b of document.querySelectorAll("#e-rail [data-tool]")) b.onclick = () => setTool(b.dataset.tool);
  for (const b of document.querySelectorAll("#e-tabs button")) b.onclick = () => setTab(b.dataset.tab);
}
