// One-time conversion: the prototype's card format (public/cards.json) to riso.strands artwork
// (public/deck.json), with the artwork package's own converter. Run: node tools/convert-artwork.mjs
//
// Every card gets the frame the game gives it (360 × 360, corners 8, clipped, a 2.5 border in the
// darkest drum), whatever its stored frame says, because the game has always drawn cards that way.
// Paper knocks out every drum, as the room's Paper swatch did. Rich blacks get the room's default
// holdback (0.6 mm) unless a card set its own: card 010's phrase relies on it.
import { readFileSync, writeFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const root = new URL("../public/", import.meta.url);
const ctx = {};
ctx.globalThis = ctx;
createContext(ctx);
runInContext(readFileSync(new URL("riso-strands-artwork.js", root), "utf8"), ctx);
const A = ctx.riso.artwork;

const src = JSON.parse(readFileSync(new URL("cards.json", root), "utf8"));
const FRAME = { w: 360, h: 360, r: 8, bw: 2.5, clip: true };

/** Paper clears every drum under it, as in the room. */
function paperKnocksOut(items) {
  for (const o of items) {
    if (o.swatch === "paper" && !o.inks) o.knockout = true;
    if (o.items) paperKnocksOut(o.items);
  }
}

const cards = src.cards.map((c) => {
  const { artwork, notes } = A.fromPrototype({ name: c.name, frame: FRAME, objects: c.objects }, { swatches: src.swatches });
  paperKnocksOut(artwork.items);
  for (const n of notes) console.log(`${c.n} ${c.name}: ${n.path}: ${n.message}`);
  const { errors } = A.parse(JSON.parse(JSON.stringify(artwork)), { untrusted: true });
  if (errors?.length) throw new Error(`${c.n} ${c.name}: ${JSON.stringify(errors)}`);
  return { n: c.n, name: c.name, artwork };
});

const deck = { fonts: src.fonts.map(({ family, weight, italic, url }) => ({ family, weight, italic, url })), press: src.press, cards };
writeFileSync(new URL("deck.json", root), JSON.stringify(deck) + "\n");
console.log(`${cards.length} cards → public/deck.json (${JSON.stringify(deck).length} bytes)`);
