// A deck in the maker (storyboard "a deck in the maker"): the top bar, the cover and instruction
// cards on a black band, the value cards on the deck's paper. Click a value to edit its word and
// meaning in the strip along the bottom; drag to reorder; "press" opens the deck's press; "public"
// publishes it; "…" renames, saves a deck file or deletes. Someone else's public deck can be
// browsed and changed here, but only a copy keeps the changes.
//
// Cards are stills from the one hidden press (make-print.mjs), kept per card and press, so a drag or
// a selection never reprints; a change to the press reprints them all.

import { parseDeck, LIMITS, linkOk, cardPress } from "./deck.mjs?v=0.3";
import { env, findMine, loadMine, updateMine, addMine, removeMine, plainCard, plainCover, isPlainCover } from "./make-store.mjs";
import { setPress, printCard, enqueue, TILE } from "./make-print.mjs";
import { openEditor, wireEditor, refreshStrip } from "./make-editor.mjs";
import { reorderable, justDragged, dragStarted, dragEnded, whenPutDown } from "./make-reorder.mjs";
import { dropLines } from "./make-marks.mjs";
import { connectLive, editLink, editorsBoard, assign } from "./make-live.mjs?v=0.1";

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
  coverFace: null, // the cover's still: { key (its design and the press), canvas }
  ui: null, // { notice, ask, home }
  live: null, // editing together (make-live.mjs), when this deck is shared for editing
  role: null, // edited together: "owner" (its creator, this browser) or "editor" (from an edit link)
  peers: new Map(), // the others editing it: id → { c, at }
};

// ---- opening and saving ------------------------------------------------------------------------

/** Opens a deck: { mine: lid } or { public: id }. False if it can't be found or read. */
export async function openDeck(route, ui) {
  ed.ui = ui;
  await instructionCards.ready;
  if (route.mine) {
    const m = findMine(route.mine);
    if (!m) return false;
    Object.assign(ed, { lid: m.lid, publicId: m.publicId ?? null, deck: m.deck, mine: true, builtIn: !!m.builtIn });
  } else {
    let deck = null;
    try {
      const r = await fetch(`decks/${encodeURIComponent(route.public)}.json`);
      if (r.ok) deck = parseDeck(await r.text(), env, { untrusted: route.public !== "default" }).deck;
    } catch {}
    if (!deck) return false;
    Object.assign(ed, { lid: null, publicId: route.public, deck, mine: false, builtIn: false });
  }
  // Copies of the built-in instruction cards (saved before they were built in) go: they're added anyway.
  const own = ed.deck.instructions.filter((c) => !instructionCards.isStandard(c));
  const hadCopies = own.length !== ed.deck.instructions.length;
  if (hadCopies && ed.mine && !ed.builtIn) ed.deck.instructions = own;
  document.body.classList.toggle("built-in", ed.builtIn); // the built-in cards themselves: nothing to play or publish
  document.body.classList.add("in-deck");
  $("deck").hidden = false;
  $("home").hidden = true;
  closePanels();
  renderAll();
  if (hadCopies && ed.mine && !ed.builtIn) changed();
  startLive();
  return true;
}

// ---- editing together (make-live.mjs) ----------------------------------------------------------

async function startLive() {
  ed.live?.close(); ed.live = null; ed.peers = new Map(); ed.role = null;
  let m = ed.mine && findMine(ed.lid);
  if (!m?.together || !m.publicId || !m.key) return;
  const lid = ed.lid;
  ed.role = m.editor ? "editor" : "owner";
  // The creator's deck needs its edit key (made when editing together began; decks from before, now).
  if (!m.editor && !m.editKey && !(await newEditKey(m))) return;
  m = findMine(lid);
  if (ed.lid !== lid) return;
  ed.live = connectLive({
    id: m.publicId, key: m.key, editKey: m.editor ? null : m.editKey, base: m.base ?? null, color: m.color,
    onRole: (role) => { if (ed.lid === lid && role !== ed.role) { ed.role = role; whenPutDown(() => { renderGrid(); renderBand(); }); } },
    onRefused: (deck, why) => {
      if (ed.lid !== lid) return;
      takeDeck(deck); updateMine(lid, (x) => { x.deck = ed.deck; });
      whenPutDown(() => { renderTop(); renderBand(); renderGrid(); printAll(); });
      ed.ui.notice("That change wasn't kept.", why.charAt(0).toUpperCase() + why.slice(1) + ".");
    },
    deck: () => ed.deck,
    onDeck: (merged) => {
      if (ed.lid !== lid) return;
      takeDeck(merged);
      updateMine(lid, (x) => { x.deck = ed.deck; });
      whenPutDown(() => { // not under a card in hand: once it's put down
        if (ed.lid !== lid) return;
        if (!$("editor").hidden) refreshStrip(); // the rest redraws when the editor closes
        else { renderTop(); renderBand(); renderGrid(); printAll(); $("values").style.background = paperCss(); if (!$("panel").hidden) renderPanel(); }
      });
    },
    onBase: (base) => updateMine(lid, (x) => { x.base = base; }),
    onPeers: (peers) => { ed.peers = peers; renderPeople(); },
    onGone: () => { updateMine(lid, (x) => { delete x.together; delete x.publicId; delete x.key; delete x.base; }); ed.publicId = null; ed.live = null; renderTop(); ed.ui.notice("This deck was taken down.", "Your copy stays in this browser."); },
    onError: (msg) => ed.ui.notice("A change didn't reach the others.", msg),
  });
  if (!m.color) updateMine(lid, (x) => { x.color = ed.live.color; });
  renderGrid(); renderBand(); renderPeople(); // with what edited together brings: locks, and for editors, no removing
}
/** A new edit key for one of your public decks (the old edit links stop working); false if the server said no. */
async function newEditKey(m) {
  const r = await fetch(`decks/${encodeURIComponent(m.publicId)}/editors`, { method: "POST", headers: { Authorization: `Bearer ${m.key}` } }).catch(() => null);
  const body = await r?.json().catch(() => null);
  if (!r?.ok || !body?.editKey) { ed.ui.notice("Editing together didn't start.", failure(r, body)); return false; }
  updateMine(m.lid, (x) => { x.editKey = body.editKey; });
  return true;
}
const isEditor = () => ed.role === "editor";
/** A value the deck's creator locked, and you're editing with them: it stays as it is. */
const lockedForMe = (v) => isEditor() && !!v?.locked;
const LOCKED = "The deck's creator locked this card.";

/** Who else is here: a dot each by the deck's name, and a ring round the card each has open. */
function renderPeople() {
  const box = $("deck-people");
  box.hidden = !ed.live;
  box.replaceChildren(...(ed.live ? [ed.live.color, ...[...ed.peers.values()].map((p) => p.c)] : []).map((c, i) => {
    const d = el("span", "person" + (i ? "" : " me")); d.style.background = c; d.title = i ? "editing with you" : "you";
    return d;
  }));
  for (const t of document.querySelectorAll("[data-held]")) { t.style.outline = ""; delete t.dataset.held; }
  for (const p of ed.peers.values()) {
    if (!p.at) continue;
    const t = ed.tiles.get(p.at) ?? document.querySelector(`[data-face="${p.at}"]`);
    if (t) { t.dataset.held = ""; t.style.outline = `3px solid ${p.c}`; t.style.outlineOffset = "3px"; }
  }
}
export function closeDeck() {
  ed.gen++;
  $("editor").hidden = true; document.body.classList.remove("in-editor");
  closePanels();
  $("deck").hidden = true;
  $("home").hidden = false;
  document.body.classList.remove("in-deck");
  const lid = ed.lid;
  ed.live?.close(); ed.live = null; ed.peers = new Map();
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
/** Takes in the deck as it now is (someone else's change): the cards whose design changed are printed again,
 *  and only those (a still is kept by its card, and the change comes into the same card). */
function takeDeck(d) {
  const was = new Map(ed.deck.values.map((v) => [v.id, JSON.stringify(v.card ?? null)]));
  assign(ed.deck, d);
  for (const v of ed.deck.values) if (v.card && was.has(v.id) && was.get(v.id) !== JSON.stringify(v.card)) ed.faces.delete(v.card);
}
function save() {
  clearTimeout(saveTimer);
  if (!ed.mine || !ed.deck) return;
  // Checked before it's kept, like every deck: an edit that breaks it isn't saved.
  const { deck, errors } = parseDeck(ed.deck, env);
  if (!deck) return ed.ui.notice("That change couldn't be saved.", `${errors[0].path}: ${errors[0].message}`);
  if (!updateMine(ed.lid, (m) => { m.deck = ed.deck; })) ed.ui.notice("This change isn't saved.", "This browser's storage is full.");
  ed.live?.push();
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
  renderPeople();
}

function renderBand() {
  const band = $("band-cards");
  band.replaceChildren();
  const cover = el("div", "cover-tile");
  cover.dataset.face = "cover";
  cover.title = "the cover · double-click to edit";
  cover.addEventListener("dblclick", () => editCard("cover"));
  // Its still as it was, at once: printed again only if the cover or the press changed (printAll).
  if (ed.coverFace) { cover.append(ed.coverFace.canvas); cover.classList.add("printed"); }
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
    if (!isEditor()) t.append(del);
    ins.append(t);
  });
  if (ed.deck.instructions.length < LIMITS.instructions) {
    const add = el("button", "ins-card add", "+");
    add.title = "a new instruction card";
    add.setAttribute("aria-label", "New instruction card");
    add.onclick = () => { const t = addInstruction(ed.deck.instructions.length - 1); if (t) editCard(t); };
    ins.append(add);
  }
  // The cards every deck ends with: built in, not edited, moved or deleted (but for the built-in cards themselves).
  if (!ed.builtIn) instructionCards.STANDARD.forEach((c, k) => {
    const t = el("div", "ins-card std");
    t.dataset.face = "std:" + k;
    t.title = "built in: every deck ends with this card";
    const face = ed.insFaces.get(insKey(c, "std" + k));
    if (face) { t.append(face); t.classList.add("printed"); }
    ins.append(t);
  });
  band.append(ins);
}

function renderGrid() {
  const grid = $("grid");
  ed.tiles.clear();
  const tiles = ed.deck.values.map((v) => {
    const t = el("div", "vcard" + (v.hidden ? " hidden" : "") + (v.locked && ed.live ? " locked" : ""));
    t.dataset.id = v.id; t.tabIndex = 0;
    t.setAttribute("role", "button"); t.setAttribute("aria-label", v.word + (v.hidden ? " (hidden)" : ""));
    const face = ed.faces.get(cardOf(v));
    if (face && face.sig === faceSig(v)) { t.append(face.canvas); t.classList.add("printed"); }
    t.append(el("div", "vword", v.word)); // its word, under it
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
  $("values-head").textContent = `values · drag to reorder · ${n - hid} in play${hid ? `, ${hid} hidden` : ""} · dealt `;
  // How the values are dealt: at random (the default) or in the order shown here.
  const deal = ed.deck.deal === "order" ? "order" : "random";
  $("values-head").append(...[["random", "at random"], ["order", "in order"]].flatMap(([v, label], k) => {
    const b = el("button", "deal-pick", label);
    b.setAttribute("aria-pressed", String(v === deal)); b.disabled = !ed.mine && v !== deal;
    b.onclick = () => { if (!ed.mine || v === deal) return; if (v === "order") ed.deck.deal = "order"; else delete ed.deck.deal; changed(); renderGrid(); };
    return k ? [" · ", b] : [b];
  }));
}

// A value without a card of its own (or with a plain one) prints as a plain card of its word.
const plainCards = new Map(); // word → plain card artwork, so the faces cache holds
function cardOf(v) {
  if (v.card) return v.card;
  if (!plainCards.has(v.word)) plainCards.set(v.word, plainCard(v.word));
  return plainCards.get(v.word);
}
const pressSig = () => JSON.stringify(ed.deck.press);
/** What a value's still was printed for: the deck's press and the card's own inks and screens. */
const faceSig = (v, sig = pressSig()) => sig + (v.inks ? JSON.stringify(v.inks) : "") + (v.screens ? JSON.stringify(v.screens) : "");
/** An instruction card's still is kept by what it says, where it is, and the press. */
const insKey = (c, i) => `${i}|${JSON.stringify(c)}|${pressSig()}`;
/** The fonts an instruction card is measured in (its lines wrap by them), loaded first. */
const insFonts = () => Promise.all(instructionCards.FACES.map((f) => document.fonts.load(f).catch(() => {})));

// ---- instruction cards: a new one, moving one, removing one ------------------------------------

const insIndex = (t) => (typeof t === "string" && t.startsWith("ins:") ? +t.slice(4) : -1);
/** An instruction card as the deck keeps it: only finished words. Blocks, list lines and tips still
 *  empty (just added, being written) stay in the editor, not in the deck. */
function finished(c) {
  const blocks = c.blocks
    .map((b) => {
      if (b.type !== "list") return b;
      const keep = b.items.map((t) => !!t.trim()), out = { ...b, items: b.items.filter((_, k) => keep[k]) };
      for (const k of ["bold", "italic"]) if (b[k]) out[k] = dropLines(b[k], b.items, keep);
      return out;
    })
    .map((b) => { const out = { ...b }; for (const k of ["bold", "italic"]) if (!out[k]?.length) delete out[k]; return out; })
    .filter((b) => (b.type === "list" ? b.items.length : b.text.trim()));
  const { heading: h, tips, links: l, blocks: _, ...look } = c, heading = h?.trim();
  const links = (l ?? []).filter((x) => x.phrase.trim() && linkOk(x.url)); // an address still being typed stays in the editor
  return { ...(heading && { heading }), ...look, blocks, tips: tips.filter((t) => t.phrase.trim() && t.text.trim()), ...(links.length && { links }) };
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
  if (isEditor()) return ed.ui.notice("Only the deck's creator can remove cards.");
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
    const ck = sig + JSON.stringify(coverArt);
    if (ed.coverFace?.key !== ck) ed.coverFace = { key: ck, canvas: await printCard(coverArt, TILE) };
    if (g === ed.gen) put(document.querySelector("[data-face=cover]"), ed.coverFace.canvas);
    await insFonts();
    for (const [i, c] of deck.instructions.entries()) {
      if (g !== ed.gen) return;
      const k = insKey(c, i);
      if (ed.insFaces.size > 120) ed.insFaces.clear(); // stills of earlier wordings
      if (!ed.insFaces.has(k)) ed.insFaces.set(k, await printCard(instructionCards.art(c, i + 1).art, TILE));
      if (g === ed.gen) put(document.querySelector(`[data-face="ins:${i}"]`), ed.insFaces.get(k));
    }
    for (const [i, c] of ed.builtIn ? [] : instructionCards.STANDARD.entries()) {
      if (g !== ed.gen) return;
      const k = insKey(c, "std" + i);
      if (!ed.insFaces.has(k)) ed.insFaces.set(k, await printCard(instructionCards.art(c, 0).art, TILE));
      if (g === ed.gen) put(document.querySelector(`[data-face="std:${i}"]`), ed.insFaces.get(k));
    }
    for (const v of deck.values) {
      if (g !== ed.gen) return;
      const art = cardOf(v), had = ed.faces.get(art), vs = faceSig(v, sig);
      if (had?.sig === vs) continue;
      setPress(v.inks || v.screens ? cardPress(deck, v) : press); // the card's own inks and screens, if any
      const canvas = await printCard(art, TILE);
      ed.faces.set(art, { sig: vs, canvas });
      if (g === ed.gen) put(ed.tiles.get(v.id), canvas);
    }
    if (g === ed.gen) refreshStrip();
  });
}

// ---- values: select, edit, drag ----------------------------------------------------------------

// A value tile's buttons (on hover): edit its card, hide it in play (or show it), duplicate it, remove it.
const TILE_ICONS = {
  lock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>',
  unlock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 5.8-1"/></svg>',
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
  // Edited together: the creator locks and unlocks cards; the others can't remove any, nor change a locked one.
  const editor = isEditor(), locked = lockedForMe(v);
  // What's on (hidden, locked) is shown on the button that turns it off, pinned: it stays when the
  // others go. The two sit last, at the row's right end, so they don't move as the others come and go.
  const on = (x) => { x.classList.add("on"); return x; };
  const sign = (kind, title) => { const x = el("span", "tbtn on sign"); x.innerHTML = TILE_ICONS[kind]; x.title = title; return x; }; // on, but not yours to change
  row.append(...[
    !locked && b("edit", "edit card", () => editCard(v.id)),
    b("duplicate", "duplicate", () => duplicateValue(v)),
    !editor && b("remove", "remove from deck", () => removeValue(v)),
    !locked ? (v.hidden ? on(b("show", "hidden in play: show it", () => toggleHidden(v))) : b("hide", "hide in play", () => toggleHidden(v))) : v.hidden && sign("show", "hidden in play"),
    ed.live && ed.role === "owner" ? (v.locked ? on(b("unlock", "locked: unlock it, so the others can edit it", () => toggleLocked(v))) : b("lock", "lock: only you can edit it", () => toggleLocked(v)))
      : ed.live && v.locked && sign("lock", "locked: only the deck's creator can edit it"),
  ].filter(Boolean));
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

    };
    t.addEventListener("pointermove", move); t.addEventListener("pointerup", up); t.addEventListener("pointercancel", up);
  });
  t.addEventListener("dblclick", () => editCard(id));
  t.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); editCard(id); } });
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
  dragStarted();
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
      try {
        bar.hidden = true;
        float.remove();
        t.classList.remove("ghost");
        if (canvas) t.prepend(canvas);
        if (!ok || at < 0) return;
        // Just before the card it was dropped before (at the end: after the last), in the deck as it is
        // now: someone else's change may have come in while it was in hand.
        const vals = ed.deck.values, me = vals.find((v) => v.id === id);
        if (!me) return; // removed meanwhile
        const before = others()[at]?.dataset.id, next = vals.filter((v) => v !== me);
        const k = before ? next.findIndex((v) => v.id === before) : -1;
        next.splice(k < 0 ? next.length : k, 0, me);
        if (next.every((v, i) => v === vals[i])) return;
        ed.deck.values = next;
        renderGrid();
        changed();
      } finally { dragEnded(); }
    },
  };
}

/** Removes a value (and its card) from the deck, after asking. */
async function removeValue(v) {
  if (v && isEditor()) return ed.ui.notice("Only the deck's creator can remove cards.");
  if (!v || !(await ed.ui.ask(`Remove “${v.word}” from this deck?`, "Its card goes with it.", ["keep it", "remove"]))) return;
  ed.deck.values = ed.deck.values.filter((x) => x !== v);
  renderGrid(); changed();
}
/** Locks a value (the deck's creator, edited together): the others can't change, hide or remove it. */
function toggleLocked(v) {
  if (ed.role !== "owner") return;
  if (v.locked) delete v.locked; else v.locked = true;
  renderGrid(); changed(); hold(v.id);
}
/** Hides a value in play, or shows it again. */
function toggleHidden(v) {
  if (lockedForMe(v)) return ed.ui.notice(LOCKED);
  v.hidden = !v.hidden;
  renderGrid(); changed(); hold(v.id);
}
/** Keeps a tile lifted (as on hover) until the pointer leaves it: its grid was just redrawn under
 *  the pointer, by one of its own buttons. */
function hold(id) {
  const t = ed.tiles.get(id);
  if (!t) return;
  t.classList.add("held");
  t.addEventListener("pointerleave", () => t.classList.remove("held"), { once: true });
}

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
/** A new value just after `v`, with a copy of its card. Its word, changed in the card editor, takes
 *  the old one's place on the card. */
function duplicateValue(v) {
  if (!v) return;
  if (ed.deck.values.length >= LIMITS.values) return ed.ui.notice("This deck is full.", `A deck holds up to ${LIMITS.values} values.`);
  const copy = { ...structuredClone(v), id: newId(), hidden: false };
  delete copy.locked; // a copy is a new card: open to edit
  ed.deck.values.splice(ed.deck.values.indexOf(v) + 1, 0, copy);
  renderGrid(); changed(); printAll(); hold(v.id);
  return copy.id;
}
/** A copy of instruction card `i`, just after it. Returns its target. */
function duplicateInstruction(i) {
  const list = ed.deck.instructions;
  if (!list[i]) return null;
  if (list.length >= LIMITS.instructions) { ed.ui.notice("This deck is full.", `A deck holds up to ${LIMITS.instructions} instruction cards.`); return null; }
  list.splice(i + 1, 0, structuredClone(list[i]));
  changed(); renderBand(); printAll();
  return "ins:" + (i + 1);
}
/** A new value: its card opens in the editor, its word ready to type. */
function newValue() {
  const id = addValue();
  if (id) editCard(id, { word: true });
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
  /** Someone else has this card open: it stays closed to you (true), and you're told. */
  locked: (t) => {
    if (lockedForMe(valueOf(t))) { ed.ui.notice(LOCKED, "Only they can change it."); return true; }
    if (!ed.live?.lockedBy(t)) return false;
    ed.ui.notice("Someone else is editing this card.", "It opens for you when they close it.");
    return true;
  },
  /** The card you have open, for the others (null: none). */
  at: (t) => { ed.live?.at(t); },
  /** The card's latest still: printed for its card as it is, or the one on its tile meanwhile. */
  faceOf: (t) => {
    if (t === "cover") return document.querySelector("[data-face=cover] canvas");
    if (insIndex(t) >= 0) return document.querySelector(`[data-face="${t}"] canvas`);
    const v = valueOf(t), f = v && ed.faces.get(cardOf(v));
    return f && f.sig === faceSig(v) ? f.canvas : ed.tiles.get(t)?.querySelector("canvas") ?? null;
  },
  save: (t, card) => {
    if (t === "cover") ed.deck.cover = card;
    else if (insIndex(t) >= 0) { if (!ed.deck.instructions[insIndex(t)]) return; ed.deck.instructions[insIndex(t)] = finished(card); renderBand(); }
    else { const v = valueOf(t); if (!v) return; v.card = card; }
    changed(); reprintSoon();
  },
  addValue: () => addValue(),
  /** Whether you can delete card `t` here: the deck's creator can, and not the cover. */
  canRemove: (t) => !isEditor() && t !== "cover",
  /** Deletes value `t` and its card (the editor has asked first). Returns the card to show next: the one
   *  after it, else the one before, or null when it was the last. */
  removeValue: (t) => {
    const v = valueOf(t);
    if (!v || isEditor()) return null;
    const i = ed.deck.values.indexOf(v);
    ed.deck.values.splice(i, 1);
    renderGrid(); changed();
    return (ed.deck.values[i] ?? ed.deck.values[i - 1])?.id ?? null;
  },
  /** A copy of card `t` (a value or an instruction card), just after it. Returns the copy's target. */
  duplicate: (t) => (insIndex(t) >= 0 ? duplicateInstruction(insIndex(t)) : t === "cover" ? null : duplicateValue(valueOf(t)) ?? null),
  /** A value's word, meaning and hidden switch (the editor's card tab, with nothing picked on the card). */
  valueOf: (t) => { const v = valueOf(t); return v && { word: v.word, meaning: v.meaning, hidden: !!v.hidden, ...(v.inks && { inks: [...v.inks] }), ...(v.screens && { screens: structuredClone(v.screens) }) }; },
  /** A value's own inks, drum by drum (null: the deck's); all null clears them. */
  setInks: (t, inks) => {
    const v = valueOf(t); if (!v || lockedForMe(v)) return;
    if (inks.some((x) => x)) v.inks = inks.map((x) => x || null); else delete v.inks;
    printAll(); changed();
  },
  /** A value's own screens, drum by drum ({ kind, lpi, angle }, parts left out for the deck's; null: the deck's). */
  setScreens: (t, screens) => {
    const v = valueOf(t); if (!v || lockedForMe(v)) return;
    const clean = screens.map((x) => (x && Object.keys(x).length ? { ...x } : null));
    if (clean.some((x) => x)) v.screens = clean; else delete v.screens;
    printAll(); changed();
  },
  setHidden: (t, h) => { const v = valueOf(t); if (!v || lockedForMe(v)) return; v.hidden = h; renderGrid(); changed(); },
  setWord: (t, w) => { const v = valueOf(t); if (!v) return; v.word = w; ed.tiles.get(t)?.setAttribute("aria-label", w); changed(); },
  setMeaning: (t, m) => { const v = valueOf(t); if (!v) return; v.meaning = m.slice(0, LIMITS.text); changed(); },
  close: (t) => {
    ed.live?.at(null);
    renderGrid(); printAll();
    renderBand();
    if (t && t !== "cover" && insIndex(t) < 0) ed.tiles.get(t)?.scrollIntoView({ block: "nearest" });
  },
};
wireEditor();

/** Opens the card editor on a value's card (or "cover", or "ins:<n>"); `opts.word`: its word ready to type. */
function editCard(id, opts) {
  if (id !== "cover" && !valueOf(id) && !ed.deck.instructions[insIndex(id)]) return;
  if (editorHooks.locked(id)) return;
  closePanels();
  openEditor(editorHooks, id, opts);
}

// ---- top bar: …, press, public, play -----------------------------------------------------------

function closePanels() {
  $("deck-menu").hidden = true;
  $("panel").hidden = true;
  $("deck-press").classList.remove("on");
  $("values").classList.remove("with-panel");
}

$("deck-back").onclick = (e) => { e.preventDefault(); save(); ed.ui.home(); };
$("deck-more").onclick = (e) => { e.stopPropagation(); $("deck-menu").hidden = !$("deck-menu").hidden; };
document.addEventListener("pointerdown", (e) => { if (!$("deck-menu").hidden && !e.target.closest("#deck-menu, #deck-more")) $("deck-menu").hidden = true; });
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || $("deck").hidden || !$("editor").hidden || document.querySelector(".popup:not([hidden])")) return;
  if (!$("deck-menu").hidden) $("deck-menu").hidden = true;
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
  const detail = m?.editor ? "It goes from this browser. The deck stays public, and its creator keeps it." : m?.publicId ? "It's public too: deleting it also takes it down." : "It's only in this browser, so it can't be brought back.";
  if (!(await ed.ui.ask(`Delete “${ed.deck.name}”?`, detail, ["keep it", "delete"]))) return;
  if (m?.publicId && m.key && !m.editor) await fetch(`decks/${m.publicId}`, { method: "DELETE", headers: { Authorization: `Bearer ${m.key}` } }).catch(() => {});
  clearTimeout(saveTimer);
  removeMine(ed.lid);
  ed.mine = false;
  ed.ui.home();
};

$("deck-play").onclick = () => {
  save();
  // Your deck plays alone, from this browser (play.js ?try=); a public one on its own board.
  // Edited together: everyone plays it on its own board.
  if (ed.live && ed.publicId) { const m = findMine(ed.lid); return void window.open(editorsBoard(ed.publicId, m.editor ? m.key : m.editKey), "board-" + ed.publicId); }
  const runs = window.RISO_RUNS ? "" : "engine=beta"; // the older engine, if chosen, carried to the board
  window.open(ed.mine ? `/play/default?try=${encodeURIComponent(ed.lid)}${runs && "&" + runs}` : `/play/${encodeURIComponent(ed.publicId)}${runs && "?" + runs}`, "_blank");
};

/** A copy of the deck open now, as a new deck of yours (the deck only: not its key, public link or
 *  editors), opened in its place. `name`, if given, is the copy's name. */
function copyDeck(name) {
  const deck = structuredClone(ed.deck);
  if (name) {
    deck.name = name;
    if (isPlainCover(deck.cover)) deck.cover = plainCover(name, deck.line);
  }
  const lid = addMine(deck);
  if (!lid) return ed.ui.notice("The copy couldn't be made.", "This browser's storage is full.");
  location.hash = `#deck/${lid}`;
}
$("copy-make").onclick = () => copyDeck();
$("m-copy").onclick = () => {
  $("deck-menu").hidden = true;
  save();
  copyDeck(`${ed.deck.name.slice(0, LIMITS.name - 5)} copy`);
};

// ---- the press panel ---------------------------------------------------------------------------

const togglePress = () => {
  const open = $("panel").hidden;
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
  if (m.together && m.editor) {
    const pick = await ed.ui.ask("you're editing this deck with its creator", [
      { link: url(m.publicId) },
      "Its board for the people editing it: a card turned over there has “edit card”.",
      { link: editorsBoard(m.publicId, m.key) },
      "You can add, move, hide and change cards, but not remove them, or change the ones its creator locked.",
    ], ["close", "stop editing"]);
    if (pick === 1) {
      updateMine(ed.lid, (x) => { delete x.together; delete x.base; delete x.key; delete x.editor; delete x.publicId; });
      ed.live?.close(); ed.live = null; ed.peers = new Map(); ed.role = null; ed.publicId = null; renderTop(); renderGrid(); renderBand();
    }
    return;
  }
  if (m.together) {
    const pick = await ed.ui.ask("this deck is public, and edited together", [
      { link: url(m.publicId) },
      "Anyone with the edit link can change it with you, live. Changes reach its board as they're made. They can't remove cards, or change the ones you lock.",
      { link: editLink(m.publicId, m.editKey) },
      "Its board for the people editing it: a card turned over there has “edit card”, to that card in the editor.",
      { link: editorsBoard(m.publicId, m.editKey) },
      "Share these two links only with people you want editing.",
    ], ["close", "take it down", "stop editing together"]);
    if (pick === 2) {
      // A new edit key, kept by nobody: the edit links stop working.
      await newEditKey(m);
      updateMine(ed.lid, (x) => { delete x.together; delete x.base; delete x.editKey; });
      ed.live?.close(); ed.live = null; ed.peers = new Map(); renderPeople();
      return;
    }
    if (pick !== 1) return;
    return takeDown(m);
  }
  const pick = await ed.ui.ask("this deck is public", [
    { link: url(m.publicId) },
    "Your changes stay on this device until you update the public copy. People playing see it when they reload.",
    "Taking it down removes it from public decks and closes its board.",
    "Or edit it together: anyone you give its edit link to can change it with you, live.",
  ], ["close", "take it down", "edit together", "update the public copy"]);
  if (pick === 2) {
    if (!(await newEditKey(m))) return;
    updateMine(ed.lid, (x) => { x.together = true; });
    await startLive();
    return publicPopup();
  }
  if (pick === 1) return takeDown(m);
  const auth = { Authorization: `Bearer ${m.key}` };
  if (pick === 3) {
    const r = await fetch(`decks/${m.publicId}`, { method: "PUT", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(ed.deck) }).catch(() => null);
    if (r?.ok) ed.ui.notice("The public copy is up to date.");
    else ed.ui.notice("The public copy wasn't updated.", failure(r, await r?.json().catch(() => null)));
  }
}
async function takeDown(m) {
  const r = await fetch(`decks/${m.publicId}`, { method: "DELETE", headers: { Authorization: `Bearer ${m.key}` } }).catch(() => null);
  if (r && (r.ok || r.status === 404)) {
    updateMine(ed.lid, (x) => { delete x.publicId; delete x.key; delete x.together; delete x.base; });
    ed.live?.close(); ed.live = null; ed.peers = new Map();
    ed.publicId = null;
    renderTop();
  } else ed.ui.notice("It's still public.", failure(r, null));
}

/** Opens a card of the open deck in the editor, once it's known whether someone else has it open
 *  (an edit link with a card: "edit card" on the deck's board). */
export async function openCard(id) {
  await ed.live?.ready();
  if (ed.deck && valueOf(id)) editCard(id);
}

/** Opens an edit link (#edit/<id>/<key>): the deck joins your decks in this browser, edited together.
 *  Returns its local id, or null. */
export async function joinDeck(id, key) {
  const had = loadMine().find((m) => m.publicId === id);
  if (had) {
    // Your own deck's edit link (you're its creator): nothing changes.
    if (!had.editor && had.editKey) return had.lid;
    updateMine(had.lid, (m) => { m.key = key; m.together = true; m.editor = true; });
    return had.lid;
  }
  let deck = null;
  try { const r = await fetch(`decks/${encodeURIComponent(id)}.json`); if (r.ok) deck = parseDeck(await r.text(), env, { untrusted: true }).deck; } catch {}
  const lid = deck && addMine(deck);
  if (lid) updateMine(lid, (m) => { m.publicId = id; m.key = key; m.together = true; m.editor = true; });
  return lid;
}
function failure(r, body) {
  if (!r) return "The server didn't answer.";
  if (body?.errors?.[0]) return `${body.errors[0].path ? body.errors[0].path + ": " : ""}${body.errors[0].message}`;
  return { 403: "This browser's key for it doesn't match.", 404: "The server no longer has it (it restarted, or it was taken down).", 413: "The deck is too big.", 429: "Too many decks were published just now. Try again in a minute.", 507: "The server holds all the decks it can." }[r.status] ?? `The server answered ${r.status}.`;
}
