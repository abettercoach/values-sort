// A deck in the maker (storyboard "a deck in the maker"): the top bar, the cover and instruction
// cards on a black band, the value cards on the deck's paper. Click a value to edit its word and
// meaning in the strip along the bottom; drag to reorder; "press" opens the deck's press; "public"
// publishes it; "…" renames, saves a deck file or deletes. Someone else's public deck can be
// browsed and changed here, but only a copy keeps the changes.
//
// Cards are stills from the one hidden press (make-print.mjs), kept per card and press, so a drag or
// a selection never reprints; a change to the press reprints them all.

import { parseDeck, LIMITS } from "./deck.mjs?v=0.1";
import { renameOnCard, wordRuns } from "./make-word.mjs";
import { env, findMine, updateMine, addMine, removeMine, plainCard, plainCover, isPlainCard, isPlainCover } from "./make-store.mjs";
import { setPress, printCard, enqueue, TILE } from "./make-print.mjs";
import { openEditor, wireEditor, refreshStrip } from "./make-editor.mjs";
import { reorderable, justDragged } from "./make-reorder.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SCREENS = { dot: "dot", square: "square", elliptical: "elliptical", line: "line", grain: "grain", bayer: "bayer", solid: "solid" };

const ed = {
  lid: null, publicId: null, deck: null, mine: false, // what's open: one of yours (lid) or a public deck (publicId)
  sel: null, // the selected value's id
  gen: 0, // bumped when what's printed changes, so stale print jobs stop
  tiles: new Map(), // value id → its tile
  faces: new WeakMap(), // card artwork → { sig, canvas }
  insFaces: new Map(), // an instruction card's key (insKey) → its still
  ui: null, // { notice, ask, home }
};

// ---- opening and saving ------------------------------------------------------------------------

/** Opens a deck: { mine: lid } or { public: id }. False if it can't be found or read. */
export async function openDeck(route, ui) {
  ed.ui = ui;
  ed.sel = null;
  if (route.mine) {
    const m = findMine(route.mine);
    if (!m) return false;
    Object.assign(ed, { lid: m.lid, publicId: m.publicId ?? null, deck: m.deck, mine: true });
  } else {
    let deck = null;
    try {
      const r = await fetch(`decks/${encodeURIComponent(route.public)}.json`);
      if (r.ok) deck = parseDeck(await r.text(), env, { untrusted: route.public !== "default" }).deck;
    } catch {}
    if (!deck) return false;
    Object.assign(ed, { lid: null, publicId: route.public, deck, mine: false });
  }
  document.body.classList.add("in-deck");
  $("deck").hidden = false;
  $("home").hidden = true;
  closePanels();
  renderAll();
  return true;
}
export function closeDeck() {
  ed.gen++;
  $("editor").hidden = true; document.body.classList.remove("in-editor");
  closePanels();
  $("deck").hidden = true;
  $("home").hidden = false;
  document.body.classList.remove("in-deck");
  const lid = ed.lid;
  ed.deck = null; ed.lid = null;
  return lid;
}

let saveTimer = 0;
/** Keeps a change: to this browser if it's yours; someone else's deck only changes on screen. */
function changed() {
  if (!ed.mine) { $("copybar").classList.add("changed"); return; }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
}
function save() {
  clearTimeout(saveTimer);
  if (!ed.mine || !ed.deck) return;
  // Checked before it's kept, like every deck: an edit that breaks it isn't saved.
  const { deck, errors } = parseDeck(ed.deck, env);
  if (!deck) return ed.ui.notice("That change couldn't be saved.", `${errors[0].path}: ${errors[0].message}`);
  if (!updateMine(ed.lid, (m) => { m.deck = ed.deck; })) ed.ui.notice("This change isn't saved.", "This browser's storage is full.");
}
addEventListener("pagehide", save);

// ---- the page ----------------------------------------------------------------------------------

function renderAll() {
  renderTop();
  renderBand();
  renderGrid();
  $("copybar").hidden = ed.mine;
  $("copybar").classList.remove("changed");
  $("values").style.background = paperCss();
  printAll();
}
const paperCss = () => { const c = riso.papers[ed.deck.press.paper]; return c ? `rgb(${c.join(",")})` : "#f5f0e4"; };

function renderTop() {
  $("deck-name").textContent = ed.deck.name;
  $("deck-public").hidden = !ed.mine;
  $("deck-public").textContent = ed.publicId && ed.mine ? "public ✓" : "public";
  for (const b of document.querySelectorAll("#deck-menu [data-mine]")) b.hidden = !ed.mine;
}

function renderBand() {
  const band = $("band-cards");
  band.replaceChildren();
  const cover = el("div", "cover-tile");
  cover.dataset.face = "cover";
  cover.title = "the cover · double-click to edit";
  cover.addEventListener("dblclick", () => editCard("cover"));
  band.append(cover);
  const ins = el("div", "ins");
  ed.deck.instructions.forEach((c, i) => {
    const t = el("div", "ins-card", String(i + 1));
    t.dataset.face = "ins:" + i;
    const first = c.blocks[0];
    t.title = (first ? (first.type === "text" ? first.text : first.items.join(" · ")) + "\n" : "") + "double-click to edit";
    t.addEventListener("dblclick", (e) => { if (!e.target.closest(".del") && !justDragged(t)) editCard("ins:" + i); });
    reorderable(t, { list: () => [...ins.querySelectorAll(".ins-card:not(.add)")], onDrop: (from, to) => moveInstructionTo(from, to) });
    const del = el("button", "del", "×");
    del.title = "delete this instruction card";
    del.setAttribute("aria-label", `Delete instruction card ${i + 1}`);
    del.onclick = async (e) => {
      e.stopPropagation();
      const first = c.blocks[0], what = c.heading || (first ? (first.type === "text" ? first.text : first.items.join(" · ")) : "");
      if (!(await ed.ui.ask(`Delete instruction card ${i + 1}?`, what ? `“${what.length > 80 ? what.slice(0, 80).trimEnd() + "…" : what}”` : "It has nothing on it yet.", ["keep it", "delete"]))) return;
      removeInstruction(i);
    };
    const face = ed.insFaces.get(insKey(c, i));
    if (face) { t.append(face); t.classList.add("printed"); }
    t.append(del);
    ins.append(t);
  });
  if (ed.deck.instructions.length < LIMITS.instructions) {
    const add = el("button", "ins-card add", "+");
    add.title = "a new instruction card";
    add.setAttribute("aria-label", "New instruction card");
    add.onclick = () => { const t = addInstruction(ed.deck.instructions.length - 1); if (t) editCard(t); };
    ins.append(add);
  }
  band.append(ins);
}

function renderGrid() {
  const grid = $("grid");
  ed.tiles.clear();
  const tiles = ed.deck.values.map((v) => {
    const t = el("div", "vcard" + (v.hidden ? " hidden" : "") + (v.id === ed.sel ? " sel" : ""));
    t.dataset.id = v.id; t.tabIndex = 0;
    t.setAttribute("role", "button"); t.setAttribute("aria-label", v.word + (v.hidden ? " (hidden)" : ""));
    const face = ed.faces.get(cardOf(v));
    if (face && face.sig === pressSig()) { t.append(face.canvas); t.classList.add("printed"); }
    if (v.hidden) t.append(el("div", "hid", "hidden"));
    t.append(tileButtons(v));
    wireTile(t, v.id);
    ed.tiles.set(v.id, t);
    return t;
  });
  const add = el("button", "vnew");
  add.innerHTML = `<b>+</b><span>new value</span>`;
  add.onclick = newValue;
  add.disabled = ed.deck.values.length >= LIMITS.values;
  grid.replaceChildren(...tiles, add, $("dropbar"));
  const n = ed.deck.values.length, hid = ed.deck.values.filter((v) => v.hidden).length;
  $("values-head").textContent = `values · drag to reorder · ${n - hid} in play${hid ? `, ${hid} hidden` : ""}`;
}

// A value without a card of its own (or with a plain one) prints as a plain card of its word.
const plainCards = new Map(); // word → plain card artwork, so the faces cache holds
function cardOf(v) {
  if (v.card) return v.card;
  if (!plainCards.has(v.word)) plainCards.set(v.word, plainCard(v.word));
  return plainCards.get(v.word);
}
const pressSig = () => JSON.stringify(ed.deck.press);
/** An instruction card's still is kept by what it says, where it is, and the press. */
const insKey = (c, i) => `${i}|${JSON.stringify(c)}|${pressSig()}`;
/** The fonts an instruction card is measured in (its lines wrap by them), loaded first. */
const insFonts = () => Promise.all(['400 22px "Space Grotesk"', 'italic 900 40px "Fraunces"'].map((f) => document.fonts.load(f).catch(() => {})));

// ---- instruction cards: a new one, moving one, removing one ------------------------------------

const insIndex = (t) => (typeof t === "string" && t.startsWith("ins:") ? +t.slice(4) : -1);
/** An instruction card as the deck keeps it: only finished words. Blocks, list lines and tips still
 *  empty (just added, being written) stay in the editor, not in the deck. */
function finished(c) {
  const blocks = c.blocks
    .map((b) => (b.type === "list" ? { ...b, items: b.items.filter((t) => t.trim()) } : b))
    .filter((b) => (b.type === "list" ? b.items.length : b.text.trim()));
  const heading = c.heading?.trim();
  return { ...(heading && { heading }), blocks, tips: c.tips.filter((t) => t.phrase.trim() && t.text.trim()) };
}
/** A new instruction card (nothing on it yet) after card `after`. Returns its target. */
function addInstruction(after) {
  if (ed.deck.instructions.length >= LIMITS.instructions) return null;
  const at = Math.min(ed.deck.instructions.length, after + 1);
  ed.deck.instructions.splice(at, 0, { blocks: [], tips: [] });
  changed(); renderBand(); printAll();
  return "ins:" + at;
}
/** Instruction card `from` to place `to` (the others shift along). */
function moveInstructionTo(from, to) {
  const list = ed.deck.instructions;
  if (from === to || !list[from] || to < 0 || to >= list.length) return;
  list.splice(to, 0, ...list.splice(from, 1));
  changed(); renderBand(); printAll();
}
/** Value `from` to place `to`, by their order in the deck. */
function moveValueTo(from, to) {
  const list = ed.deck.values;
  if (from === to || !list[from] || to < 0 || to >= list.length) return;
  list.splice(to, 0, ...list.splice(from, 1));
  changed(); renderGrid();
}
function moveInstruction(i, d) {
  const list = ed.deck.instructions, j = i + d;
  if (j < 0 || j >= list.length) return "ins:" + i;
  [list[i], list[j]] = [list[j], list[i]];
  changed(); renderBand(); printAll();
  return "ins:" + j;
}
function removeInstruction(i) {
  ed.deck.instructions.splice(i, 1);
  changed(); renderBand(); printAll();
  return ed.deck.instructions.length ? "ins:" + Math.min(i, ed.deck.instructions.length - 1) : "cover";
}

/** Prints whatever isn't printed in this press yet: the cover, then the values in order. */
function printAll() {
  const g = ++ed.gen, deck = ed.deck, sig = pressSig(), press = structuredClone(deck.press);
  const coverArt = deck.cover ?? plainCover(deck.name, deck.line);
  enqueue(async () => {
    if (g !== ed.gen) return;
    setPress(press);
    const put = (host, canvas) => {
      if (!host) return;
      host.querySelector("canvas")?.remove();
      host.prepend(canvas);
      requestAnimationFrame(() => host.classList.add("printed"));
    };
    put(document.querySelector("[data-face=cover]"), await printCard(coverArt, TILE));
    await insFonts();
    for (const [i, c] of deck.instructions.entries()) {
      if (g !== ed.gen) return;
      const k = insKey(c, i);
      if (ed.insFaces.size > 120) ed.insFaces.clear(); // stills of earlier wordings
      if (!ed.insFaces.has(k)) ed.insFaces.set(k, await printCard(instructionCards.art(c, i + 1).art, TILE));
      if (g === ed.gen) put(document.querySelector(`[data-face="ins:${i}"]`), ed.insFaces.get(k));
    }
    for (const v of deck.values) {
      if (g !== ed.gen) return;
      const art = cardOf(v), had = ed.faces.get(art);
      if (had?.sig === sig) continue;
      const canvas = await printCard(art, TILE);
      ed.faces.set(art, { sig, canvas });
      if (g === ed.gen) put(ed.tiles.get(v.id), canvas);
    }
    if (g === ed.gen) refreshStrip();
  });
}

// ---- values: select, edit, drag ----------------------------------------------------------------

// A value tile's buttons (on hover): edit its card, hide it in play (or show it), duplicate it, remove it.
const TILE_ICONS = {
  edit: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16l1-4 8-8 3 3-8 8z M11.5 5.5l3 3"/></svg>',
  hide: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 10s3-5 7.5-5 7.5 5 7.5 5-3 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.2"/></svg>',
  show: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 10s3-5 7.5-5 7.5 5 7.5 5-3 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.2"/><path d="M4 16L16 4"/></svg>',
  duplicate: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9" height="9" rx="1.5"/><path d="M13 4.5H5.5a1 1 0 0 0-1 1V13"/></svg>',
  remove: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg>',
};
function tileButtons(v) {
  const row = el("div", "tbtns");
  const b = (kind, title, fn) => {
    const x = el("button", "tbtn " + kind);
    x.innerHTML = TILE_ICONS[kind]; x.title = title; x.setAttribute("aria-label", `${title}: ${v.word}`);
    x.addEventListener("pointerdown", (e) => e.stopPropagation()); // a button, not a drag
    x.addEventListener("dblclick", (e) => e.stopPropagation());
    x.onclick = (e) => { e.stopPropagation(); fn(); };
    return x;
  };
  row.append(
    b("edit", "edit card", () => editCard(v.id)),
    v.hidden ? b("show", "show in play", () => toggleHidden(v)) : b("hide", "hide in play", () => toggleHidden(v)),
    b("duplicate", "duplicate", () => duplicateValue(v)),
    b("remove", "remove from deck", () => removeValue(v)),
  );
  return row;
}
function wireTile(t, id) {
  t.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".tbtns")) return;
    const sx = e.clientX, sy = e.clientY;
    let drag = null;
    t.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!drag && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) drag = startDrag(t, id, ev);
      drag?.move(ev);
    };
    const up = (ev) => {
      t.removeEventListener("pointermove", move); t.removeEventListener("pointerup", up); t.removeEventListener("pointercancel", up);
      if (drag) drag.drop(ev.type === "pointerup");
      else if (ev.type === "pointerup") select(id);
    };
    t.addEventListener("pointermove", move); t.addEventListener("pointerup", up); t.addEventListener("pointercancel", up);
  });
  t.addEventListener("dblclick", () => editCard(id));
  t.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(id); } });
}

/** Drag to reorder: the card follows the pointer, its place stays as an outline, and a bar shows
 *  where it will land. The order here is the order the pile is dealt in. */
function startDrag(t, id, ev) {
  const r = t.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
  const float = el("div", "vfloat");
  const canvas = t.querySelector("canvas");
  if (canvas) float.append(canvas);
  document.body.append(float);
  t.classList.add("ghost");
  const grid = $("grid"), bar = $("dropbar");
  let at = -1;
  const others = () => [...ed.tiles.values()].filter((x) => x !== t);
  const move = (e) => {
    float.style.transform = `translate(${e.clientX - dx}px, ${e.clientY - dy}px) rotate(5deg)`;
    // The place it would land: before the first card the pointer is above or to the left of.
    const list = others();
    at = list.findIndex((o) => {
      const b = o.getBoundingClientRect();
      return e.clientY < b.top || (e.clientY <= b.bottom && e.clientX < b.left + b.width / 2);
    });
    if (at < 0) at = list.length;
    const g = grid.getBoundingClientRect(), ref = list[at] ?? list[list.length - 1];
    if (!ref) { bar.hidden = true; return; }
    const b = ref.getBoundingClientRect(), x = list[at] ? b.left - 12 : b.right + 10;
    Object.assign(bar.style, { left: `${x - g.left}px`, top: `${b.top - g.top}px`, height: `${b.height}px` });
    bar.hidden = false;
    // Near the top or bottom of the values, they scroll.
    const box = $("values").getBoundingClientRect();
    if (e.clientY < box.top + 40) $("values").scrollBy(0, -12);
    else if (e.clientY > box.bottom - 40) $("values").scrollBy(0, 12);
  };
  move(ev);
  return {
    move,
    drop(ok) {
      bar.hidden = true;
      float.remove();
      t.classList.remove("ghost");
      if (canvas) t.prepend(canvas);
      if (!ok || at < 0) return;
      const vals = ed.deck.values;
      const ids = others().map((o) => o.dataset.id);
      ids.splice(at, 0, id);
      const next = ids.map((x) => vals.find((v) => v.id === x));
      if (next.every((v, i) => v === vals[i])) return;
      ed.deck.values = next;
      renderGrid();
      changed();
    },
  };
}

function select(id) {
  ed.sel = id;
  for (const [vid, t] of ed.tiles) t.classList.toggle("sel", vid === id);
  const v = ed.deck.values.find((x) => x.id === id);
  if (!v) return closeStrip();
  $("strip").hidden = false;
  $("values").classList.add("with-strip");
  $("s-word").value = v.word;
  $("s-meaning").value = v.meaning;
  $("s-hidden").checked = v.hidden;
  $("s-design").textContent = isPlainCard(v.card) || !v.card ? "plain card · edit card" : "edit card";
  wordNote(v);
}
function closeStrip() {
  ed.sel = null;
  for (const t of ed.tiles.values()) t.classList.remove("sel");
  $("strip").hidden = true;
  $("values").classList.remove("with-strip");
}
const selected = () => ed.deck?.values.find((v) => v.id === ed.sel);

// Renaming starts each time from the word and card the field had when it was focused, so typing
// through a short word on the way to a long one doesn't lose a split word's cut.
let renaming = null; // { id, word, card } while the word field has focus
const wordNote = (v) => {
  const designed = v.card && !isPlainCard(v.card);
  const note = $("s-note");
  note.hidden = !designed;
  if (designed) note.textContent = wordRuns(renaming?.id === v.id ? renaming.card : v.card, renaming?.id === v.id ? renaming.word : v.word).length
    ? "Changing the word changes it on the card too. Edit the card if it doesn't look right."
    : "This card's design doesn't show the word, so it won't change. Edit the card to change it.";
};
$("s-word").addEventListener("focus", () => { const v = selected(); if (v) renaming = { id: v.id, word: v.word, card: v.card }; });
$("s-word").addEventListener("input", () => {
  const v = selected(), w = $("s-word").value.trim().slice(0, LIMITS.name);
  if (!v || !w) return; // a value needs a word: an empty field keeps the last one
  v.word = w;
  if (isPlainCard(v.card)) { v.card = plainCard(w); reprintSoon(); }
  else if (!v.card) reprintSoon();
  else if (renaming?.id === v.id) {
    const r = renameOnCard(renaming.card, renaming.word, w);
    if (r.follows) { v.card = r.card; reprintSoon(); }
  }
  ed.tiles.get(v.id)?.setAttribute("aria-label", w);
  changed();
});
$("s-word").addEventListener("blur", () => { const v = selected(); renaming = null; if (v) $("s-word").value = v.word; });
$("s-meaning").addEventListener("input", () => { const v = selected(); if (v) { v.meaning = $("s-meaning").value.slice(0, LIMITS.text); changed(); } });
$("s-hidden").addEventListener("change", () => {
  const v = selected();
  if (!v) return;
  v.hidden = $("s-hidden").checked;
  renderGrid(); changed();
});
/** Removes a value (and its card) from the deck, after asking. */
async function removeValue(v) {
  if (!v || !(await ed.ui.ask(`Remove “${v.word}” from this deck?`, "Its card goes with it.", ["keep it", "remove"]))) return;
  ed.deck.values = ed.deck.values.filter((x) => x !== v);
  if (ed.sel === v.id) closeStrip();
  renderGrid(); changed();
}
/** Hides a value in play, or shows it again. */
function toggleHidden(v) {
  v.hidden = !v.hidden;
  if (ed.sel === v.id) $("s-hidden").checked = v.hidden;
  renderGrid(); changed();
}
$("s-remove").onclick = () => removeValue(selected());
$("s-close").onclick = closeStrip;
$("s-design").onclick = () => ed.sel && editCard(ed.sel);
$("s-duplicate").onclick = () => duplicateValue();

let reprintTimer = 0;
const reprintSoon = () => { clearTimeout(reprintTimer); reprintTimer = setTimeout(printAll, 250); };

/** An id no value in the deck has yet. */
function newId() {
  const ids = new Set(ed.deck.values.map((v) => v.id));
  let n = ed.deck.values.length + 1, id;
  do id = "v" + String(n++).padStart(3, "0"); while (ids.has(id));
  return id;
}
/** Adds a value with a plain card of its word. Returns its id. */
function addValue() {
  if (ed.deck.values.length >= LIMITS.values) return null;
  const id = newId();
  const word = "new value";
  ed.deck.values.push({ id, word, meaning: "", hidden: false, card: plainCard(word) });
  renderGrid(); changed(); printAll();
  return id;
}
/** A new value just after the selected one, with a copy of its card: the word field is ready for
 *  the new word, which takes the old one's place on the card. */
function duplicateValue(v = selected()) {
  if (!v) return;
  if (ed.deck.values.length >= LIMITS.values) return ed.ui.notice("This deck is full.", `A deck holds up to ${LIMITS.values} values.`);
  const copy = { ...structuredClone(v), id: newId(), hidden: false };
  ed.deck.values.splice(ed.deck.values.indexOf(v) + 1, 0, copy);
  renderGrid(); changed(); printAll();
  select(copy.id);
  ed.tiles.get(copy.id)?.scrollIntoView({ block: "nearest" });
  $("s-word").focus(); $("s-word").select();
}
function newValue() {
  const id = addValue();
  if (!id) return;
  select(id);
  ed.tiles.get(id)?.scrollIntoView({ block: "nearest" });
  $("s-word").select(); $("s-word").focus();
}

// ---- the card editor (make-editor.mjs) ---------------------------------------------------------

const coverOf = () => ed.deck.cover ?? plainCover(ed.deck.name, ed.deck.line);
const valueOf = (id) => ed.deck.values.find((x) => x.id === id);
const editorHooks = {
  get deck() { return ed.deck; },
  targets: () => ["cover", ...ed.deck.instructions.map((_, i) => "ins:" + i), ...ed.deck.values.map((v) => v.id)],
  labelOf: (t) => (t === "cover" ? "the cover" : insIndex(t) >= 0 ? `instruction card ${insIndex(t) + 1}` : valueOf(t)?.word ?? ""),
  /** A card's artwork; an instruction card's words ({ blocks, tips }). */
  cardOf: (t) => (t === "cover" ? coverOf() : insIndex(t) >= 0 ? ed.deck.instructions[insIndex(t)] : cardOf(valueOf(t))),
  addInstruction, moveInstruction, removeInstruction,
  /** Reorders the instruction cards ("ins") or the values ("values"): from place to place. */
  reorder: (kind, from, to) => (kind === "ins" ? moveInstructionTo(from, to) : moveValueTo(from, to)),
  flush: () => save(),
  /** The card's latest still: printed for its card as it is, or the one on its tile meanwhile. */
  faceOf: (t) => {
    if (t === "cover") return document.querySelector("[data-face=cover] canvas");
    if (insIndex(t) >= 0) return document.querySelector(`[data-face="${t}"] canvas`);
    const v = valueOf(t), f = v && ed.faces.get(cardOf(v));
    return f?.sig === pressSig() ? f.canvas : ed.tiles.get(t)?.querySelector("canvas") ?? null;
  },
  save: (t, card) => {
    if (t === "cover") ed.deck.cover = card;
    else if (insIndex(t) >= 0) { if (!ed.deck.instructions[insIndex(t)]) return; ed.deck.instructions[insIndex(t)] = finished(card); renderBand(); }
    else { const v = valueOf(t); if (!v) return; v.card = card; }
    changed(); reprintSoon();
  },
  addValue: () => addValue(),
  close: (t) => {
    renderGrid(); printAll();
    renderBand();
    if (t && t !== "cover" && insIndex(t) < 0) { select(t); ed.tiles.get(t)?.scrollIntoView({ block: "nearest" }); }
  },
};
wireEditor();

/** Opens the card editor on a value's card (or "cover"). */
function editCard(id) {
  if (id !== "cover" && !valueOf(id) && !ed.deck.instructions[insIndex(id)]) return;
  closePanels();
  openEditor(editorHooks, id);
}

// ---- top bar: …, press, public, play -----------------------------------------------------------

function closePanels() {
  $("deck-menu").hidden = true;
  $("panel").hidden = true;
  $("deck-press").classList.remove("on");
  $("values").classList.remove("with-panel");
  closeStrip();
}

$("deck-back").onclick = (e) => { e.preventDefault(); save(); ed.ui.home(); };
$("deck-more").onclick = (e) => { e.stopPropagation(); $("deck-menu").hidden = !$("deck-menu").hidden; };
document.addEventListener("pointerdown", (e) => { if (!$("deck-menu").hidden && !e.target.closest("#deck-menu, #deck-more")) $("deck-menu").hidden = true; });
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || $("deck").hidden || !$("editor").hidden || document.querySelector(".popup:not([hidden])")) return;
  if (!$("deck-menu").hidden) $("deck-menu").hidden = true;
  else if (!$("strip").hidden) closeStrip();
  else if (!$("panel").hidden) togglePress();
});

$("m-rename").onclick = () => {
  $("deck-menu").hidden = true;
  const name = $("deck-name"), input = el("input", "rename");
  input.value = ed.deck.name; input.maxLength = LIMITS.name; input.setAttribute("aria-label", "Deck name");
  name.replaceWith(input); input.select(); input.focus();
  let done = false;
  const finish = (keep) => {
    if (done) return; done = true;
    const v = input.value.trim();
    if (keep && v && v !== ed.deck.name) {
      ed.deck.name = v;
      if (isPlainCover(ed.deck.cover)) { ed.deck.cover = plainCover(v, ed.deck.line); printAll(); }
      changed();
    }
    name.textContent = ed.deck.name;
    input.replaceWith(name);
  };
  input.onkeydown = (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") { e.stopPropagation(); finish(false); } };
  input.onblur = () => finish(true);
};
$("m-save").onclick = () => {
  $("deck-menu").hidden = true;
  // The deck only: never its key or anything else this browser keeps about it.
  const blob = new Blob([JSON.stringify(ed.deck, null, 2)], { type: "application/json" });
  const a = el("a"); a.href = URL.createObjectURL(blob);
  a.download = (ed.deck.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "deck") + ".json";
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("m-delete").onclick = async () => {
  $("deck-menu").hidden = true;
  const m = findMine(ed.lid);
  const detail = m?.publicId ? "It's public too: deleting it also takes it down." : "It's only in this browser, so it can't be brought back.";
  if (!(await ed.ui.ask(`Delete “${ed.deck.name}”?`, detail, ["keep it", "delete"]))) return;
  if (m?.publicId && m.key) await fetch(`decks/${m.publicId}`, { method: "DELETE", headers: { Authorization: `Bearer ${m.key}` } }).catch(() => {});
  clearTimeout(saveTimer);
  removeMine(ed.lid);
  ed.mine = false;
  ed.ui.home();
};

$("deck-play").onclick = () => {
  save();
  // Your deck plays alone, from this browser (play.js ?try=); a public one on its own board.
  window.open(ed.mine ? `/play/default?try=${encodeURIComponent(ed.lid)}` : `/play/${encodeURIComponent(ed.publicId)}`, "_blank");
};

$("copy-make").onclick = () => {
  const lid = addMine(structuredClone(ed.deck));
  if (!lid) return ed.ui.notice("The copy couldn't be made.", "This browser's storage is full.");
  location.hash = `#deck/${lid}`;
};

// ---- the press panel ---------------------------------------------------------------------------

const togglePress = () => {
  const open = $("panel").hidden;
  closeStrip();
  $("panel").hidden = !open;
  $("deck-press").classList.toggle("on", open);
  $("values").classList.toggle("with-panel", open);
  if (open) renderPanel();
};
$("deck-press").onclick = togglePress;
$("panel-close").onclick = togglePress;

const INKS = Object.keys(riso.inks).sort((a, b) => riso.inks[a].name.localeCompare(riso.inks[b].name));
function renderPanel() {
  const p = ed.deck.press;
  const drums = $("p-drums");
  drums.replaceChildren(...p.inks.map((ink, i) => {
    const row = el("div", "drum");
    const dot = el("span", "dot"); dot.style.background = riso.inks[ink]?.hex ?? "#000";
    const sel = el("select");
    sel.setAttribute("aria-label", `Ink for pass ${i + 1}`);
    for (const k of INKS) sel.append(new Option(riso.inks[k].name, k, false, k === ink));
    sel.onchange = () => { p.inks[i] = sel.value; dot.style.background = riso.inks[sel.value].hex; pressChanged(); };
    row.append(dot, el("span", "pass", `pass ${i + 1}`), sel, el("span", "scr", `${SCREENS[p.screens[i]] ?? p.screens[i]} · ${p.drums[i].lpi} lpi`));
    return row;
  }));
  const papers = $("p-papers");
  papers.replaceChildren(...env.papers.map((name) => {
    const b = el("button", "paper" + (name === p.paper ? " on" : ""));
    const sw = el("span", "sw"); sw.style.background = `rgb(${riso.papers[name].join(",")})`;
    b.append(sw, el("span", "", name));
    b.onclick = () => { p.paper = name; renderPanel(); $("values").style.background = paperCss(); pressChanged(); };
    return b;
  }));
  for (const k of ["edges", "tooth", "registration"]) {
    const r = $(`p-${k}`);
    r.value = p.texture[k];
    r.oninput = () => { p.texture[k] = Number(r.value); pressChanged(); };
  }
  for (const b of document.querySelectorAll("#p-boil button")) {
    b.classList.toggle("on", b.dataset.boil === p.texture.boil);
    b.onclick = () => { p.texture.boil = b.dataset.boil; renderPanel(); changed(); };
  }
}
let pressTimer = 0;
function pressChanged() {
  changed();
  clearTimeout(pressTimer);
  pressTimer = setTimeout(printAll, 120); // the cards reprint once the slider or menu settles
}

// ---- public ------------------------------------------------------------------------------------

$("deck-public").onclick = publicPopup;
async function publicPopup() {
  save();
  const m = findMine(ed.lid);
  if (!m) return;
  const url = (id) => `${location.origin}/play/${id}`;
  if (!m.publicId) {
    const go = await ed.ui.ask("make this deck public?", [
      "Listed in public decks. Anyone can play it on its board or make their own copy.",
      "Everything in it is public: its name, values, meanings and cards. Don't put anything in it that names a person.",
      "Only this browser can change it or take it down later.",
      `Its board gets a random address: ${location.host}/play/……`,
    ], ["keep private", "make public"]);
    if (!go) return;
    const r = await fetch("decks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ed.deck) }).catch(() => null);
    const body = await r?.json().catch(() => null);
    if (!r?.ok || !body?.id) return ed.ui.notice("It isn't public.", failure(r, body));
    updateMine(ed.lid, (x) => { x.publicId = body.id; x.key = body.key; });
    ed.publicId = body.id;
    renderTop();
    return publicPopup();
  }
  const pick = await ed.ui.ask("this deck is public", [
    { link: url(m.publicId) },
    "Your changes stay on this device until you update the public copy. People playing see it when they reload.",
    "Taking it down removes it from public decks and closes its board.",
  ], ["close", "take it down", "update the public copy"]);
  const auth = { Authorization: `Bearer ${m.key}` };
  if (pick === 2) {
    const r = await fetch(`decks/${m.publicId}`, { method: "PUT", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(ed.deck) }).catch(() => null);
    if (r?.ok) ed.ui.notice("The public copy is up to date.");
    else ed.ui.notice("The public copy wasn't updated.", failure(r, await r?.json().catch(() => null)));
  } else if (pick === 1) {
    const r = await fetch(`decks/${m.publicId}`, { method: "DELETE", headers: auth }).catch(() => null);
    if (r && (r.ok || r.status === 404)) {
      updateMine(ed.lid, (x) => { delete x.publicId; delete x.key; });
      ed.publicId = null;
      renderTop();
    } else ed.ui.notice("It's still public.", failure(r, null));
  }
}
function failure(r, body) {
  if (!r) return "The server didn't answer.";
  if (body?.errors?.[0]) return `${body.errors[0].path ? body.errors[0].path + ": " : ""}${body.errors[0].message}`;
  return { 403: "This browser's key for it doesn't match.", 404: "The server no longer has it (it restarted, or it was taken down).", 413: "The deck is too big.", 429: "Too many decks were published just now. Try again in a minute.", 507: "The server holds all the decks it can." }[r.status] ?? `The server answered ${r.status}.`;
}
