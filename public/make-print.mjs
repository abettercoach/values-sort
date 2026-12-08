// The maker's press. A page can only hold a few live presses, so one hidden press prints everything
// the maker shows, one thing at a time, and the page keeps each print as a still canvas: a deck's
// square on home, its cover and its value cards on the deck screen. Hovering or dragging moves a
// still; only a change to the deck's press or a card reprints.

export const SQUARE = 200; // the press's sheet, CSS px: the biggest still it prints
export const COVER = 124; // the cover card's side in a home square, CSS px
export const TILE = 150; // a card's side on the deck screen, CSS px
export const BLEED = 6; // paper printed around a card's still, CSS px (clipped off on the page)
export const CARD = 360; // a card's side, artwork units
export const ARTWORK = { schema: "riso-artwork", version: 1, units: "px" };

let base; // the room's press settings (cards.json), under what a deck's press names
/** The fonts the press prints with, as files (print-fonts.js): set once the room's list is in. */
export let printFaces = [];
const printer = { sk: null, press: null, art: null, screens: "" };
const backs = new Map(); // back artwork by ink, parsed once

/** Loads the room's press settings and fonts, and starts the hidden press in `host`. */
export async function startPrinter(host) {
  const room = await (await fetch("cards.json")).json();
  base = room.press;
  await Promise.all((room.fonts ?? []).map(addFont));
  printFaces = await printFonts(room.fonts ?? []);
  await new Promise((ok) => new p5((sk) => {
    sk.setup = () => { sk.createCanvas(SQUARE, SQUARE, sk.WEBGL); sk.noLoop(); printer.sk = sk; ok(); };
  }, host));
}

/** The site's own fonts that aren't in a stylesheet (Zorzal, Sato), from cards.json's list. */
async function addFont(f) {
  try {
    const face = new FontFace(f.family, `url(${f.url})`, { weight: String(f.weight || 400), style: f.italic ? "italic" : "normal" });
    document.fonts.add(await face.load());
  } catch (e) { console.warn("font", f.family, e); }
}

/** A new press on sketch `sk` for a deck's press `p`, its sheet `w` by `h` CSS px (square if no h). */
export function newPress(sk, p, w, h = w) {
  return riso.createPress(sk, {
    inks: p.inks, paper: p.paper, screens: p.screens, seed: base.seed,
    sheet: [(w * 25.4) / 96, (h * 25.4) / 96], display: { quality: base.quality, ppi: 96 },
  });
}

/** Sets any press to a deck's: its inks, paper, drums and texture over the room's settings (as
 *  play.js prints a deck). Still: nothing boils. */
export function applyPress(press, p) {
  const slop = p.texture.registration;
  press.drums.forEach((d, i) => {
    const b = base.drums[i], s = p.drums[i];
    d.ink = p.inks[i]; d.screen.lpi = s.lpi; d.screen.angle = s.angle; d.density = s.density;
    d.visible = true; d.invert = false; d.offset = b.off.map((v) => v * slop); d.rotation = b.rot * slop;
  });
  press.paper = p.paper; press.order = [0, 1, 2, 3]; press.seed = base.seed;
  press.view.x = 0; press.view.y = 0; press.view.zoom = 1;
  press.effects = { ...base.fx, edges: p.texture.edges, tooth: p.texture.tooth, mottle: base.fx.mottle > 0 ? base.fx.mottle : false };
  press.boil = { rate: 0 }; // a still (an empty boil boils at the press's defaults); the card editor sets its own
  press.updateColors();
}

/** The hidden press set to a deck's press. A new press only when the screens change. */
export function setPress(p) {
  if (!printer.press || printer.screens !== p.screens.join()) {
    printer.art?.remove(); printer.press?.remove();
    printer.press = newPress(printer.sk, p, SQUARE);
    printer.art = riso.artwork(printer.press, { atlasSize: 4096, defaultFont: "Space Grotesk", fonts: printFaces });
    printer.screens = p.screens.join();
  }
  applyPress(printer.press, p);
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
export async function fontsOf(artwork) {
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

/** A home square: the deck's backs on its paper, and its cover as a separate still. */
export async function printSquare(press, cover) {
  setPress(press);
  const k = COVER / CARD, at = (dx, dy, rotate) => ({ x: (SQUARE - COVER) / 2 + dx, y: (SQUARE - COVER) / 2 + dy, scale: k, rotate });
  const square = await print([[backArt(2, "stipple", 0), at(9, 5, 9)], [backArt(1, "lines", 30), at(-7, 3, -6)]]);
  const face = cover ? await printCard(cover, COVER) : null;
  return { square, face };
}

/** One card (an artwork in card units) at `size` CSS px, with BLEED of paper around it. Set the
 *  press first (setPress). */
export async function printCard(artwork, size = TILE) {
  await fontsOf(artwork);
  const c = (SQUARE - size) / 2;
  return print([[riso.artwork.parse(artwork).artwork, { x: c, y: c, scale: size / CARD, rotate: 0 }]], [c - BLEED, c - BLEED, size + 2 * BLEED, size + 2 * BLEED]);
}

/** One layer of a card, alone (an artwork in card units) and fitted into a square `size` CSS px: `box`
 *  is where it prints on the card (card units). Something small isn't blown up past 4 times a tile's
 *  scale, so a thin line stays a line. Set the press first (setPress). */
export async function printLayer(artwork, box, size) {
  await fontsOf(artwork);
  const c = (SQUARE - size) / 2, s = Math.min(size / Math.max(box.w, box.h, 1), (4 * TILE) / CARD);
  const x = c + (size - box.w * s) / 2 - box.x * s, y = c + (size - box.h * s) / 2 - box.y * s;
  return print([[riso.artwork.parse(artwork).artwork, { x, y, scale: s, rotate: 0 }]], [c, c, size, size]);
}

let queue = Promise.resolve();
/** Runs print jobs one after another: one press, one thing at a time. */
export const enqueue = (job) => (queue = queue.then(job).catch((e) => console.warn("print", e)));
