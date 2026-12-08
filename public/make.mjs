// The deck maker (/make). Home is the one plain page: your decks, kept in this browser, and the
// public decks the server lists, each a square of its own paper with its cover printed in its own
// inks over two of its card backs. A deck opens in the deck screen (make-deck.mjs): #deck/<local id>
// for yours, #public/<id> for a public one.

import { parseDeck, newDeck } from "./deck.mjs?v=0.1";
import { env, loadMine, addMine, updateMine, plainCover } from "./make-store.mjs";
import { startPrinter, printSquare, enqueue, COVER, BLEED } from "./make-print.mjs";
import { openDeck, closeDeck, joinDeck, openCard } from "./make-deck.mjs";

const $ = (id) => document.getElementById(id);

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
  if (!addMine(checked.deck)) return notice("This browser has no room for another deck.", "Its storage is full.");
  render();
}
const where = (e) => (e.path ? `${e.path}: ${e.message}` : e.message);

// ---- home squares ------------------------------------------------------------------------------

const stills = new Map(); // printed squares by deck, so home can redraw without reprinting
/** Prints a square through the one press, after whatever it's printing now. */
const printLater = (el, key, press, cover) => {
  const show = ({ square, face }) => {
    el.append(square);
    if (face) el.append(face);
  };
  if (stills.has(key)) { show(stills.get(key)); el.classList.add("printed"); return; }
  enqueue(async () => {
    const { square, face } = await printSquare(press, cover);
    square.className = "base";
    if (face) {
      face.className = "cover";
      face.style.width = face.style.height = `${COVER + 2 * BLEED}px`;
      face.style.clipPath = `inset(${BLEED}px round ${(8 * COVER) / 360}px)`;
    }
    stills.set(key, { square, face });
    show({ square, face });
    requestAnimationFrame(() => el.classList.add("printed"));
  });
};

function deckTile(key, href, name, status, press, cover, lost) {
  const d = document.createElement("a"), sq = document.createElement("div");
  d.className = "deck" + (lost ? " lost" : ""); d.href = href; sq.className = "square";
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
function render() {
  const mine = loadMine(), listed = new Set((publicList ?? []).map((d) => d.id)), ours = new Set();
  $("yours").replaceChildren(...mine.map((m) => {
    if (m.publicId) ours.add(m.publicId);
    const lost = m.publicId && publicList && !listed.has(m.publicId);
    const status = !m.publicId ? "private" : lost ? "was public · publish again" : `public · /play/${m.publicId}`;
    return deckTile("mine:" + m.lid, "#deck/" + m.lid, m.deck.name, status, m.deck.press, m.deck.cover, lost);
  }), newDeckTile());
  const pub = $("public");
  if (!publicList) { pub.replaceChildren(Object.assign(document.createElement("p"), { className: "empty", textContent: "The public decks didn't load." })); return; }
  const order = (d) => (d.id === "default" ? 0 : d.builtIn ? 1 : 2); // the default deck first, then the others the site ships
  pub.replaceChildren(...publicList.filter((d) => !ours.has(d.id)).sort((a, b) => order(a) - order(b)).map((d) =>
    deckTile("public:" + d.id, "#public/" + d.id, d.name, d.builtIn && d.id === "default" ? "the default deck" : "public", d.press, d.cover)));
}
async function loadPublic() {
  try { const r = await fetch("decks"); publicList = r.ok ? (await r.json()).decks : null; } catch { publicList = null; }
}

// ---- notices and questions ---------------------------------------------------------------------

function notice(title, detail = "") {
  $("notice-title").textContent = title; $("notice-detail").textContent = detail;
  $("notice").hidden = false; $("notice-ok").focus();
}
$("notice-ok").onclick = () => { $("notice").hidden = true; };
addEventListener("keydown", (e) => { if (e.key === "Escape") $("notice").hidden = true; });

/** A popup with a title, paragraphs (text, or { link } for an address to copy) and buttons, the
 *  last one the main one. Resolves the index of the button chosen; Escape counts as the first. */
function ask(title, paragraphs, buttons) {
  const box = $("ask");
  $("ask-title").textContent = title;
  const body = $("ask-body");
  body.replaceChildren(...[paragraphs].flat().map((p) => {
    if (typeof p === "string") return Object.assign(document.createElement("p"), { textContent: p });
    const row = document.createElement("div"), code = document.createElement("code"), copy = document.createElement("button");
    row.className = "link"; code.textContent = p.link; copy.className = "plain"; copy.textContent = "copy";
    copy.onclick = () => navigator.clipboard?.writeText(p.link).then(() => { copy.textContent = "copied"; }, () => {});
    row.append(code, copy);
    return row;
  }));
  return new Promise((done) => {
    const finish = (i) => { box.hidden = true; removeEventListener("keydown", key, true); done(i); };
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); finish(0); } };
    addEventListener("keydown", key, true);
    $("ask-buttons").replaceChildren(...buttons.map((label, i) => {
      const b = document.createElement("button");
      b.className = "plain" + (i === buttons.length - 1 ? " solid" : ""); b.textContent = label;
      b.onclick = () => finish(i);
      return b;
    }));
    box.hidden = false;
    $("ask-buttons").lastChild.focus();
  });
}

// Open a deck file: a good one becomes a new deck of yours; one that isn't a deck says why.
$("open").onclick = () => $("file").click();
$("file").onchange = async () => {
  const f = $("file").files[0];
  $("file").value = "";
  if (!f) return;
  const { deck, errors } = parseDeck(await f.text(), env, { untrusted: true });
  if (!deck) return notice("That file isn't a deck.", errors[0] ? where(errors[0]) : "");
  if (!addMine(deck)) return notice("This browser has no room for another deck.", "Its storage is full.");
  render();
};

// ---- where you are: home or a deck -------------------------------------------------------------

const ui = { notice, ask, home: () => { location.hash = ""; } };
// The built-in instruction cards (every deck ends with them) and the notice card (the board's top right
// corner), each edited as a deck of its own: a copy in this browser, from its file the first time.
// "save a deck file" gives the file to ship.
const BUILT_IN = { "#built-in": "built-in-cards.json", "#notice": "notice-card.json" };
async function builtInDeck(file) {
  const had = loadMine().find((m) => m.builtIn === file || (m.builtIn === true && file === BUILT_IN["#built-in"]));
  if (had) return had.lid;
  let deck = null;
  try { const r = await fetch(file); if (r.ok) deck = parseDeck(await r.text(), env).deck; } catch {}
  const lid = deck && addMine(deck);
  if (lid) updateMine(lid, (m) => { m.builtIn = file; });
  return lid;
}
let cardNext = null; // a card to open once its deck is (an edit link from "edit card")
async function route() {
  if (BUILT_IN[location.hash]) {
    const lid = await builtInDeck(BUILT_IN[location.hash]);
    if (lid) { location.replace("#deck/" + encodeURIComponent(lid)); return; }
    notice("Those cards didn't load.", "");
  }
  const j = /^#edit\/([a-z0-9-]+)\/([A-Za-z0-9_-]{20,})(?:\/([A-Za-z0-9_-]{1,40}))?$/.exec(location.hash);
  if (j) {
    // An edit link: the deck joins yours, edited together. The key leaves the address bar. With a
    // card ("edit card" on its board), that card opens in the editor.
    const lid = await joinDeck(j[1], j[2]);
    if (lid) { cardNext = j[3] ?? null; location.replace("#deck/" + encodeURIComponent(lid)); return; }
    history.replaceState(null, "", location.pathname);
    notice("That deck isn't here.", "The server doesn't have it, and it isn't in this browser.");
  }
  const m = /^#(deck|public)\/(.+)$/.exec(location.hash);
  if (m) {
    const id = decodeURIComponent(m[2]);
    if (await openDeck(m[1] === "deck" ? { mine: id } : { public: id }, ui)) { if (cardNext) { openCard(cardNext); cardNext = null; } return; }
    notice("That deck isn't here.", m[1] === "deck" ? "It isn't one of the decks in this browser." : "The server doesn't have it.");
    history.replaceState(null, "", location.pathname);
  }
  const lid = closeDeck();
  if (lid) stills.delete("mine:" + lid); // it may have changed: its square prints again
  await loadPublic();
  render();
}
addEventListener("hashchange", route);

await document.fonts.ready;
await startPrinter($("press"));
route();
