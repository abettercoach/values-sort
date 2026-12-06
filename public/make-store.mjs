// Your decks, kept in this browser (localStorage). Nothing about them leaves it unless you publish
// one. Each entry: { lid, deck, publicId?, key? }, newest first. `key` is the one way to change or
// take down a deck you published; it's never in a saved deck file.

import { parseDeck } from "./deck.mjs?v=0.1";
import { ARTWORK, CARD } from "./make-print.mjs";

const STORE = "values-sort-maker-1";
export const env = { artwork: riso.artwork, inks: Object.keys(riso.inks), papers: Object.keys(riso.papers) };

export function loadMine() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(STORE))?.decks ?? []; } catch {}
  // Checked again on the way in, like any deck: what doesn't parse is left out.
  return Array.isArray(list) ? list.flatMap((d) => {
    const { deck } = parseDeck(d?.deck, env);
    return deck && typeof d.lid === "string" ? [{ ...d, deck }] : [];
  }) : [];
}
/** Saves the list; false if the browser has no room. */
export function saveMine(list) {
  try { localStorage.setItem(STORE, JSON.stringify({ decks: list })); return true; } catch { return false; }
}
/** Adds a deck as the newest of yours; its local id, or null if it couldn't be saved. */
export function addMine(deck) {
  const list = loadMine(), lid = crypto.randomUUID();
  list.unshift({ lid, deck });
  return saveMine(list) ? lid : null;
}
export const findMine = (lid) => loadMine().find((m) => m.lid === lid) ?? null;
/** Changes one of your decks in place: `fn(entry)` edits it. False if it's gone or didn't save. */
export function updateMine(lid, fn) {
  const list = loadMine(), m = list.find((d) => d.lid === lid);
  if (!m) return false;
  fn(m);
  return saveMine(list);
}
export const removeMine = (lid) => saveMine(loadMine().filter((m) => m.lid !== lid));

// Until the card editor exists, a deck's own new cards are plain: the word (or the deck's name)
// set in type. A plain card is redrawn when its word changes; a designed card keeps its own type.
const PLAIN_COVER = "Plain cover", PLAIN_CARD = "Plain card";
export const isPlainCover = (a) => a?.name === PLAIN_COVER;
export const isPlainCard = (a) => a?.name === PLAIN_CARD;
export function plainCover(name, line) {
  return { ...ARTWORK, name: PLAIN_COVER, swatches: { ink: { inks: { 0: 1 } } }, items: [{ type: "frame", w: CARD, h: CARD, corner: 8, border: { width: 2.5, swatch: "ink" }, items: [
    { type: "text", x: 0, y: 110, w: CARD, h: 130, text: name, font: "Fraunces", weight: 900, italic: true, size: 44, leading: 1.05, align: "center", inks: { 0: 1 }, inset: 24 },
    { type: "text", x: 0, y: 250, w: CARD, h: 40, text: line, font: "IBM Plex Mono", weight: 600, size: 13, caps: true, tracking: 1.5, align: "center", inks: { 0: 1 }, inset: 24 },
  ] }] };
}
export function plainCard(word) {
  return { ...ARTWORK, name: PLAIN_CARD, swatches: { ink: { inks: { 0: 1 } } }, items: [{ type: "frame", w: CARD, h: CARD, corner: 8, border: { width: 2.5, swatch: "ink" }, items: [
    { type: "text", x: 0, y: 130, w: CARD, h: 100, text: word, font: "Fraunces", weight: 600, size: 40, leading: 1.05, align: "center", inks: { 0: 1 }, inset: 24 },
  ] }] };
}
