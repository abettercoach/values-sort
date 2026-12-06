// Builds the prototype's stand-in decks (public/decks/default.json, and blue-pink.json: the same deck
// in another press) from what the game has
// today: the 11 cards already converted to artwork (public/deck.json), their press (cards.json),
// and the landing page's instructions and tooltips. Run: node tools/build-deck.mjs
// The owner will supply the real default deck; this one only has to exercise the format.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { parseDeck, SCHEMA, VERSION } from "../public/deck.mjs";

const pub = new URL("../public/", import.meta.url);
const read = (f) => readFileSync(new URL(f, pub), "utf8");

// riso.strands and its artwork package, for the names and the artwork parser the deck checks against.
const ctx = {};
ctx.globalThis = ctx;
createContext(ctx);
runInContext(read("riso-strands.js"), ctx);
runInContext(read("riso-strands-artwork.js"), ctx);
const env = { artwork: ctx.riso.artwork, inks: Object.keys(ctx.riso.inks), papers: Object.keys(ctx.riso.papers) };

const cards = JSON.parse(read("deck.json")).cards;
const old = JSON.parse(read("cards.json")).press;

// The word each card prints (the card files are named in Spanish).
const WORDS = ["accountability", "achievement", "adaptability", "adventure", "altruism", "ambition", "authenticity", "equilibrium", "beauty", "being the best", "belonging"];

// The cover: the landing page's banner and title, on a card.
const cover = {
  schema: "riso-artwork", version: 1, units: "px", name: "Cover",
  items: [{
    type: "frame", w: 360, h: 360, corner: 8, border: { width: 2.5, swatch: "ink" },
    items: [
      { type: "rect", x: 0, y: 0, w: 360, h: 170, inks: { 0: 1 } },
      { type: "text", x: 6, y: 40, w: 360, h: 120, text: "VALUES\nSORT", font: "Archivo Black", weight: 400, size: 44, leading: 1, tracking: 1.5, inks: { 0: 1 }, mode: "invert", pattern: { kind: "lines", angle: 45, spacing: 2.5, weight: 0.45, strands: 1, gaps: 0 }, inset: 16 },
      { type: "text", x: 0, y: 36, w: 360, h: 120, text: "VALUES\nSORT", font: "Archivo Black", weight: 400, size: 44, leading: 1, tracking: 1.5, swatch: "paper", knockout: true, inset: 16 },
      { type: "text", x: 0, y: 196, w: 360, h: 40, text: "a values card sort", font: "Fraunces", weight: 400, italic: true, size: 22, inks: { 1: 1 }, inset: 16 },
      { type: "text", x: 0, y: 250, w: 360, h: 90, text: "values (n.) what's important or right, what matters\nsort (v.) to examine in order to clarify", font: "Space Grotesk", weight: 400, size: 12, leading: 1.5, inks: { 1: 1 }, inset: 16 },
    ],
  }],
  swatches: { ink: { inks: { 0: 1 } } },
};

// The landing page's three instructions, one card each, with their tooltips (play.js TIPS).
const instructions = [
  { blocks: [{ type: "text", text: "Sort each card into one of three piles: Yes, Maybe, and No." }],
    tips: [
      { phrase: "Yes", text: "Yes. Yes means Yes.\n\nThese are values you resonate with. They represent what matters to you. How you like to live.\n\nSometimes our values are in conflict with each other. That's cool too." },
      { phrase: "Maybe", text: "Maybe.\n\nThese matter some of the time, or to some part of you. Leave them here while you think. You can always move them later." },
      { phrase: "No", text: "No.\n\nThey may be someone else's values. They may be yours in the future. They may have been yours in the past. But not today. Saying No is what gives the Yes pile its meaning." },
    ] },
  { blocks: [{ type: "text", text: "Notice which cards in the Yes and Maybe piles feel like Should. Consider moving them to the No pile." }],
    tips: [{ phrase: "Should", text: "Should?\n\nAre you drawn to some values because its expected by family, community, or peers? Shoulds can feel like doubt, pressure, or a forced sense of duty. Sometimes the values we pick up aren't the values we want.\n\nAnd yet some, or even many, of the values we were taught are values we are genuinely aligned with.\n\nWhich Shoulds to let go and which Shoulds to embrace, only you can tell." }] },
  { blocks: [{ type: "text", text: "Of the remaining Yes and Maybe cards, ask: Which values wake you up in the morning? Double click to highlight them." }],
    tips: [{ phrase: "Which values wake you up in the morning", text: "Does it make you light up? Is it motivating, or perhaps profoundly soothing?\n\nWhat moves some people is different from what moves others, and yet we all have values that make us look forward to another day." }] },
];

const deck = {
  schema: SCHEMA, version: VERSION,
  name: "Values Sort", line: "a values card sort", language: "en",
  press: {
    inks: old.inks, paper: old.paper, screens: old.screens,
    drums: old.drums.map((d) => ({ lpi: d.lpi, angle: d.angle, density: d.density })),
    texture: { edges: old.fx.edges, tooth: old.fx.tooth, registration: old.slop, boil: old.boil === true ? "full" : old.boil || "off" },
  },
  cover,
  instructions,
  values: cards.map((c, i) => ({ id: "v" + c.n, word: WORDS[i], meaning: "", hidden: false, card: c.artwork })),
};

// A second stand-in: the same deck in another press, to show that each deck prints in its own.
const second = { ...deck, name: "Values Sort, blue and pink", press: { ...deck.press, inks: ["blue", "fluorescentPink", "blue", "fluorescentPink"] } };

mkdirSync(new URL("decks/", pub), { recursive: true });
for (const [id, d] of [["default", deck], ["blue-pink", second]]) {
  const { errors } = parseDeck(d, env, { untrusted: true });
  if (errors.length) { console.error(id, errors); process.exit(1); }
  writeFileSync(new URL(`decks/${id}.json`, pub), JSON.stringify(d) + "\n");
  console.log(`${d.values.length} values, ${d.instructions.length} instruction cards → public/decks/${id}.json (${JSON.stringify(d).length} bytes)`);
}
