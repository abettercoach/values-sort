// The deck maker's home (/make): your decks, kept in this browser, and the public decks the server
// lists. Each deck is a square of its own paper with its cover printed in its own inks, over two of
// its card backs. One press prints every square in turn and the page keeps each print as a still
// (a page can only hold a few live presses), so hovering moves the still: nothing reprints.

import { parseDeck, newDeck } from "./deck.mjs?v=0.1";

const STORE = "values-sort-maker-1"; // your decks: { decks: [{ lid, deck, publicId?, key? }] }, newest first
const SQUARE = 200; // a square's side, CSS px
const COVER = 124; // the cover card's side in a square, CSS px
const BLEED = 6; // paper printed around the cover's still, CSS px (clipped off on the page)
const CARD = 360; // a card's side, artwork units
const ARTWORK = { schema: "riso-artwork", version: 1, units: "px" };
const $ = (id) => document.getElementById(id);
const env = { artwork: riso.artwork, inks: Object.keys(riso.inks), papers: Object.keys(riso.papers) };

// ---- your decks, in this browser ---------------------------------------------------------------

function loadMine() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(STORE))?.decks ?? []; } catch {}
  // Checked again on the way in, like any deck: what doesn't parse is left out.
  return Array.isArray(list) ? list.flatMap((d) => {
    const { deck } = parseDeck(d?.deck, env);
    return deck && typeof d.lid === "string" ? [{ ...d, deck }] : [];
  }) : [];
}
function saveMine(list) {
  try { localStorage.setItem(STORE, JSON.stringify({ decks: list })); return true; }
  catch { notice("This browser has no room for another deck.", "Its storage is full."); return false; }
}
function addMine(deck) {
  const list = loadMine();
  list.unshift({ lid: crypto.randomUUID(), deck });
  if (saveMine(list)) render();
}

/** A plain cover from the deck's name and line, until covers can be designed. */
function plainCover(name, line) {
  return { ...ARTWORK, name: "Cover", swatches: { ink: { inks: { 0: 1 } } }, items: [{ type: "frame", w: CARD, h: CARD, corner: 8, border: { width: 2.5, swatch: "ink" }, items: [
    { type: "text", x: 0, y: 110, w: CARD, h: 130, text: name, font: "Fraunces", weight: 900, italic: true, size: 44, leading: 1.05, align: "center", inks: { 0: 1 }, inset: 24 },
    { type: "text", x: 0, y: 250, w: CARD, h: 40, text: line, font: "IBM Plex Mono", weight: 600, size: 13, caps: true, tracking: 1.5, align: "center", inks: { 0: 1 }, inset: 24 },
  ] }] };
}
/** New deck: Blank (no values, a plain cover) or a copy of the default deck. */
async function makeDeck(kind) {
  let deck;
  if (kind === "default") {
    const r = await fetch("decks/default.json");
    deck = r.ok ? (await r.json()) : null;
  } else {
    deck = newDeck();
    deck.cover = plainCover(deck.name, deck.line);
  }
  const checked = deck && parseDeck(deck, env);
  if (!checked?.deck) return notice("That deck couldn't be made.", checked?.errors?.[0] ? where(checked.errors[0]) : "The default deck didn't load.");
  addMine(checked.deck);
}
const where = (e) => (e.path ? `${e.path}: ${e.message}` : e.message);

// ---- the press: prints a deck's square, then its cover, into stills ------------------------------

let base; // the room's press settings (cards.json), under what a deck's press names
const printer = { sk: null, press: null, art: null, screens: "" };
const backs = new Map(); // back artwork by ink, parsed once

function startPrinter() {
  return new Promise((ok) => new p5((sk) => {
    sk.setup = () => { sk.createCanvas(SQUARE, SQUARE, sk.WEBGL); sk.noLoop(); printer.sk = sk; ok(); };
  }, $("press")));
}
/** The press set to a deck's: its inks, paper, screens, drums and texture over the room's settings
 *  (as play.js prints a deck). A new press only when the screens change. */
function setPress(p) {
  if (!printer.press || printer.screens !== p.screens.join()) {
    printer.art?.remove(); printer.press?.remove();
    printer.press = riso.createPress(printer.sk, {
      inks: p.inks, paper: p.paper, screens: p.screens, seed: base.seed,
      sheet: [(SQUARE * 25.4) / 96, (SQUARE * 25.4) / 96], display: { quality: base.quality, ppi: 96 },
    });
    printer.art = riso.artwork(printer.press, { defaultFont: "Space Grotesk" });
    printer.screens = p.screens.join();
  }
  const press = printer.press, slop = p.texture.registration;
  press.drums.forEach((d, i) => {
    const b = base.drums[i], s = p.drums[i];
    d.ink = p.inks[i]; d.screen.lpi = s.lpi; d.screen.angle = s.angle; d.density = s.density;
    d.visible = true; d.invert = false; d.offset = b.off.map((v) => v * slop); d.rotation = b.rot * slop;
  });
  press.paper = p.paper; press.order = [0, 1, 2, 3]; press.seed = base.seed;
  press.view.x = 0; press.view.y = 0; press.view.zoom = 1;
  press.effects = { ...base.fx, edges: p.texture.edges, tooth: p.texture.tooth, mottle: base.fx.mottle > 0 ? base.fx.mottle : false };
  const tiny = 1e-6; // a still: nothing boils
  press.boil = { rate: 1e-9, registration: 0, edges: tiny, tooth: tiny, paperTexture: tiny };
  press.updateColors();
}
/** A card back: a pattern in one of the deck's inks, like the pile's. */
function backArt(ink, kind, angle) {
  const key = `${ink}:${kind}`;
  if (!backs.has(key)) backs.set(key, riso.artwork.parse({ ...ARTWORK, items: [{ type: "frame", w: CARD, h: CARD, corner: 8, items: [
    { type: "rect", x: 0, y: 0, w: CARD, h: CARD, corner: 8, swatch: "paper", knockout: true },
    { type: "rect", x: 16, y: 16, w: CARD - 32, h: CARD - 32, corner: 4, inks: { [ink]: 1 }, pattern: { kind, angle, spacing: 9, weight: 0.4 } },
    { type: "rect", x: 0, y: 0, w: CARD, h: CARD, corner: 8, stroke: 2.5, inks: { [ink]: 1 } },
  ] }] }).artwork);
  return backs.get(key);
}
const PAPER = riso.artwork.parse({ ...ARTWORK, items: [{ type: "rect", x: 0, y: 0, w: SQUARE, h: SQUARE, swatch: "paper", knockout: true }] }).artwork;
/** Prints placements ([artwork, at]) over bare paper and copies the part `crop` (CSS px) of it. */
async function print(placements, crop = [0, 0, SQUARE, SQUARE]) {
  const art = printer.art, placed = [art.place(PAPER, { x: 0, y: 0, pinned: true })];
  for (const [a, at] of placements) placed.push(art.place(a, { ...at, pinned: true }));
  let frames = 0;
  for (;;) {
    art.draw(); printer.press.print();
    if (!art.stats.pending || ++frames > 120) break;
    await new Promise(requestAnimationFrame); // type and patterns still rasterizing
  }
  const src = printer.sk.canvas, k = src.width / SQUARE, out = document.createElement("canvas");
  out.width = Math.round(crop[2] * k); out.height = Math.round(crop[3] * k);
  out.getContext("2d").drawImage(src, crop[0] * k, crop[1] * k, crop[2] * k, crop[3] * k, 0, 0, out.width, out.height);
  for (const pl of placed) pl.remove();
  return out;
}
/** Loads the fonts an artwork names. */
async function fontsOf(artwork) {
  const faces = new Set();
  const walk = (o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === "object") {
      if (o.type === "text") faces.add(`${o.italic ? "italic " : ""}${o.weight ?? 400} 16px "${o.font || "Space Grotesk"}"`);
      Object.values(o).forEach(walk);
    }
  };
  walk(artwork);
  await Promise.all([...faces].map((f) => document.fonts.load(f).catch(() => {})));
}
/** A deck's square: its backs on its paper, and its cover as a separate still. */
async function printSquare(press, cover) {
  setPress(press);
  const k = COVER / CARD, at = (dx, dy, rotate) => ({ x: (SQUARE - COVER) / 2 + dx, y: (SQUARE - COVER) / 2 + dy, scale: k, rotate });
  const square = await print([[backArt(2, "stipple", 0), at(9, 5, 9)], [backArt(1, "lines", 30), at(-7, 3, -6)]]);
  let face = null;
  if (cover) {
    await fontsOf(cover);
    const c = (SQUARE - COVER) / 2 - BLEED;
    face = await print([[riso.artwork.parse(cover).artwork, at(0, 0, 0)]], [c, c, COVER + 2 * BLEED, COVER + 2 * BLEED]);
  }
  return { square, face };
}
let queue = Promise.resolve();
const stills = new Map(); // printed squares by deck, so the page can redraw without reprinting
/** Prints squares one after another: one press, one deck at a time. */
const printLater = (el, key, press, cover) => {
  const show = ({ square, face }) => {
    el.append(square);
    if (face) el.append(face);
  };
  if (stills.has(key)) { show(stills.get(key)); el.classList.add("printed"); return; }
  queue = queue.then(async () => {
    try {
      const { square, face } = await printSquare(press, cover);
      square.className = "base";
      el.append(square);
      if (face) {
        face.className = "cover";
        face.style.width = face.style.height = `${COVER + 2 * BLEED}px`;
        face.style.clipPath = `inset(${BLEED}px round ${(8 * COVER) / CARD}px)`;
      }
      stills.set(key, { square, face });
      show({ square, face });
      requestAnimationFrame(() => el.classList.add("printed"));
    } catch (e) { console.warn("square", e); }
  });
};

// ---- the page ----------------------------------------------------------------------------------

function deckTile(key, name, status, press, cover, lost) {
  const d = document.createElement("div"), sq = document.createElement("div");
  d.className = "deck" + (lost ? " lost" : ""); sq.className = "square";
  const n = document.createElement("div"), s = document.createElement("div");
  n.className = "name"; n.textContent = name; s.className = "status"; s.textContent = status;
  d.append(sq, n, s);
  printLater(sq, key, press, cover);
  return d;
}
function newDeckTile() {
  const b = document.createElement("div");
  b.className = "new"; b.tabIndex = 0; b.setAttribute("role", "group"); b.setAttribute("aria-label", "New deck");
  b.innerHTML = `<div class="plus" aria-hidden="true"><b>+</b><span>new deck</span></div><div class="label">new deck</div>
    <div class="choices"><button data-kind="blank">blank</button><button data-kind="default">default</button></div>`;
  // On touch there's no hover: the first tap shows the two, the second chooses.
  b.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse" && !b.classList.contains("open")) { b.classList.add("open"); e.preventDefault(); } });
  b.addEventListener("click", (e) => {
    const kind = e.target.closest("button")?.dataset.kind;
    if (kind && (b.classList.contains("open") || matchMedia("(hover: hover)").matches || e.detail === 0)) makeDeck(kind);
  });
  return b;
}
document.addEventListener("pointerdown", (e) => { for (const n of document.querySelectorAll(".new.open")) if (!n.contains(e.target)) n.classList.remove("open"); });

let publicList = null; // the server's list, once fetched
async function render() {
  const mine = loadMine(), listed = new Set((publicList ?? []).map((d) => d.id)), ours = new Set();
  const yours = $("yours");
  yours.replaceChildren(...mine.map((m) => {
    if (m.publicId) ours.add(m.publicId);
    const lost = m.publicId && publicList && !listed.has(m.publicId);
    const status = !m.publicId ? "private" : lost ? "was public · publish again" : `public · /play/${m.publicId}`;
    return deckTile("mine:" + m.lid, m.deck.name, status, m.deck.press, m.deck.cover, lost);
  }), newDeckTile());
  const pub = $("public");
  if (!publicList) { pub.replaceChildren(Object.assign(document.createElement("p"), { className: "empty", textContent: "The public decks didn't load." })); return; }
  const order = (d) => (d.id === "default" ? 0 : d.builtIn ? 1 : 2); // the default deck first, then the others the site ships
  pub.replaceChildren(...publicList.filter((d) => !ours.has(d.id)).sort((a, b) => order(a) - order(b)).map((d) =>
    deckTile("public:" + d.id, d.name, d.builtIn && d.id === "default" ? "the default deck" : "public", d.press, d.cover)));
}

function notice(title, detail = "") {
  $("notice-title").textContent = title; $("notice-detail").textContent = detail;
  $("notice").hidden = false; $("notice-ok").focus();
}
$("notice-ok").onclick = () => { $("notice").hidden = true; };
addEventListener("keydown", (e) => { if (e.key === "Escape") $("notice").hidden = true; });

// Open a deck file: a good one becomes a new deck of yours; one that isn't a deck says why.
$("open").onclick = () => $("file").click();
$("file").onchange = async () => {
  const f = $("file").files[0];
  $("file").value = "";
  if (!f) return;
  const { deck, errors } = parseDeck(await f.text(), env, { untrusted: true });
  if (!deck) return notice("That file isn't a deck.", errors[0] ? where(errors[0]) : "");
  addMine(deck);
};

base = (await (await fetch("cards.json")).json()).press;
await document.fonts.ready;
await startPrinter();
try { const r = await fetch("decks"); publicList = r.ok ? (await r.json()).decks : null; } catch {}
render();
