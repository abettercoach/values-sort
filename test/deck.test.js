// The deck file: what parseDeck accepts, refuses and cleans up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { parseDeck, newDeck, dealt, cardInks, cardScreens, cardPress, LIMITS } from "../public/deck.mjs";

const pub = new URL("../public/", import.meta.url);
const read = (f) => readFileSync(new URL(f, pub), "utf8");
const ctx = {};
ctx.globalThis = ctx;
createContext(ctx);
runInContext(read("riso-strands.js"), ctx);
runInContext(read("riso-strands-artwork.js"), ctx);
const env = { artwork: ctx.riso.artwork, inks: Object.keys(ctx.riso.inks), papers: Object.keys(ctx.riso.papers) };
const def = () => JSON.parse(read("decks/default.json"));
const paths = (r) => r.errors.map((e) => e.path);

test("the default deck parses, trusted and untrusted, from an object or its text", () => {
  for (const untrusted of [false, true]) {
    const r = parseDeck(def(), env, { untrusted });
    assert.deepEqual(r.errors, []);
    assert.equal(r.deck.values.length, 12);
    assert.equal(r.deck.instructions.length, 4);
  }
  assert.deepEqual(parseDeck(read("decks/default.json"), env).errors, []);
});

test("a new deck parses", () => {
  assert.deepEqual(parseDeck(newDeck("Mine"), env).errors, []);
});

test("not a deck, another schema or another version is refused", () => {
  assert.deepEqual(paths(parseDeck("{", env)), [""]);
  assert.deepEqual(paths(parseDeck([], env)), [""]);
  assert.deepEqual(paths(parseDeck({ ...def(), schema: "x" }, env)), ["schema"]);
  assert.deepEqual(paths(parseDeck({ ...def(), version: 1 }, env)), ["version"]);
});

test("press names must be the app's", () => {
  const d = def();
  d.press.inks[2] = "glitter";
  d.press.paper = "vellum";
  assert.deepEqual(paths(parseDeck(d, env)), ["press.inks[2]", "press.paper"]);
});

test("press numbers are clamped, boil is checked", () => {
  const d = def();
  d.press.drums[0].lpi = 500;
  d.press.texture.edges = -3;
  const r = parseDeck(d, env);
  assert.equal(r.deck.press.drums[0].lpi, 80);
  assert.equal(r.deck.press.texture.edges, 0);
  d.press.texture.boil = "wild";
  assert.deepEqual(paths(parseDeck(d, env)), ["press.texture.boil"]);
});

test("value ids are required, well formed and unique", () => {
  const d = def();
  d.values[1].id = d.values[0].id;
  d.values[2].id = "has space";
  delete d.values[3].id;
  assert.deepEqual(paths(parseDeck(d, env)), ["values[1].id", "values[2].id", "values[3].id"]);
});

test("a value's own inks: drum by drum over the deck's, names checked, left out when none", () => {
  const d = def();
  d.press.inks = ["black", "black", "black", "black"];
  d.values[0].inks = [null, "blue", null, null];
  d.values[1].inks = [null, null, null, null];
  const r = parseDeck(d, env);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.deck.values[0].inks, [null, "blue", null, null]);
  assert.ok(!("inks" in r.deck.values[1]));
  assert.deepEqual(cardInks(r.deck, r.deck.values[0]), ["black", "blue", "black", "black"]);
  assert.deepEqual(cardInks(r.deck, r.deck.values[1]), ["black", "black", "black", "black"]);
  const e = def();
  e.values[0].inks = [null, "glitter", null, null];
  e.values[1].inks = ["blue"];
  assert.deepEqual(paths(parseDeck(e, env)), ["values[0].inks[1]", "values[1].inks"]);
});

test("a value's own screens: drum by drum and part by part over the deck's, checked, left out when none", () => {
  const d = def();
  d.values[0].screens = [{ kind: "line", lpi: 30 }, null, { angle: 200 }, {}];
  d.values[1].screens = [null, null, {}, null];
  const r = parseDeck(d, env);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.deck.values[0].screens, [{ kind: "line", lpi: 30 }, null, { angle: 180 }, null]);
  assert.ok(!("screens" in r.deck.values[1]));
  const p = r.deck.press, sc = cardScreens(r.deck, r.deck.values[0]);
  assert.deepEqual(sc[0], { kind: "line", lpi: 30, angle: p.drums[0].angle });
  assert.deepEqual(sc[1], { kind: p.screens[1], lpi: p.drums[1].lpi, angle: p.drums[1].angle });
  assert.equal(sc[2].angle, 180);
  const cp = cardPress(r.deck, r.deck.values[0]);
  assert.equal(cp.screens[0], "line"); assert.equal(cp.drums[0].lpi, 30); assert.equal(cp.drums[0].density, p.drums[0].density);
  assert.deepEqual(cardPress(r.deck, r.deck.values[1]), { ...p, inks: p.inks, screens: p.screens, drums: p.drums });
  const e = def();
  e.values[0].screens = [{ kind: "zigzag" }, "dot", null, null];
  e.values[1].screens = [null];
  assert.deepEqual(paths(parseDeck(e, env)), ["values[0].screens[0].kind", "values[0].screens[1]", "values[1].screens"]);
});

test("a value needs a word; hidden values are kept but not dealt", () => {
  const d = def();
  d.values[0].word = "";
  assert.deepEqual(paths(parseDeck(d, env)), ["values[0].word"]);
  const e = def();
  e.values[4].hidden = true;
  const r = parseDeck(e, env);
  assert.equal(r.deck.values.length, 12);
  assert.equal(dealt(r.deck).length, 11);
  assert.ok(!dealt(r.deck).some((v) => v.id === e.values[4].id));
});

test("bad artwork on a card is reported under that card", () => {
  const d = def();
  d.values[0].card = { schema: "something-else", items: "none" };
  const r = parseDeck(d, env, { untrusted: true });
  assert.equal(r.deck, null);
  assert.ok(r.errors.every((e) => e.path.startsWith("values[0].card")));
});

test("instruction cards: text and list blocks, tips with a phrase and text", () => {
  const d = def();
  d.instructions[0].blocks.push({ type: "list", items: ["one", "two"] });
  assert.deepEqual(parseDeck(d, env).errors, []);
  d.instructions[0].blocks.push({ type: "image", src: "x" });
  d.instructions[1].tips[0].phrase = "";
  assert.deepEqual(paths(parseDeck(d, env)), ["instructions[0].blocks[2].type", "instructions[1].tips[0].phrase"]);
});

test("instruction cards: an optional heading, kept as given", () => {
  const d = def();
  d.instructions[0].heading = "How to sort";
  assert.equal(parseDeck(d, env).deck.instructions[0].heading, "How to sort");
  const none = def();
  delete none.instructions[0].heading;
  assert.equal("heading" in parseDeck(none, env).deck.instructions[0], false, "none: no heading field");
  d.instructions[1].heading = "x".repeat(500);
  assert.deepEqual(paths(parseDeck(d, env)), ["instructions[1].heading"]);
});

test("instruction cards: sizes, alignment, space, where the words sit, bold and italic words", () => {
  const d = def();
  const c = d.instructions[0], b = c.blocks[0], len = b.type === "list" ? b.items.join("\n").length : b.text.length;
  Object.assign(c, { headingSize: "large", headingAlign: "center", place: "center" });
  Object.assign(b, { size: "small", align: "right", space: "none", bold: [[0, 2]], italic: [[1, len]] });
  const got = parseDeck(d, env).deck.instructions[0];
  assert.deepEqual([got.headingSize, got.headingAlign, got.place], ["large", "center", "center"]);
  const g = got.blocks[0];
  assert.deepEqual([g.size, g.align, g.space, g.bold, g.italic], ["small", "right", "none", [[0, 2]], [[1, len]]]);

  const plain = def();
  Object.assign(plain.instructions[0], { headingSize: "normal", headingAlign: "left", place: "top" });
  Object.assign(plain.instructions[0].blocks[0], { size: "normal", align: "left", space: "normal", bold: [] });
  assert.deepEqual(parseDeck(plain, env).deck.instructions[0], parseDeck(def(), env).deck.instructions[0], "the defaults are left out");

  const bad = def();
  Object.assign(bad.instructions[0], { place: "middle" });
  Object.assign(bad.instructions[0].blocks[0], { size: 40, bold: [[0, len + 1]], italic: [[3, 3]] });
  assert.deepEqual(paths(parseDeck(bad, env)), ["instructions[0].place", "instructions[0].blocks[0].size", "instructions[0].blocks[0].bold", "instructions[0].blocks[0].italic"]);
});

test("limits: too many values, too long a word, too big a file", () => {
  const d = def();
  d.values = Array.from({ length: LIMITS.values + 1 }, (_, i) => ({ id: "v" + i, word: "w" }));
  assert.deepEqual(paths(parseDeck(d, env)), ["values"]);
  const e = def();
  e.values[0].word = "x".repeat(LIMITS.name + 1);
  assert.deepEqual(paths(parseDeck(e, env)), ["values[0].word"]);
  assert.deepEqual(paths(parseDeck(" ".repeat(LIMITS.bytes + 1), env)), [""]);
});

test("unknown fields: kept from our own files, dropped from someone else's", () => {
  const d = { ...def(), notes: "draft" };
  assert.equal(parseDeck(d, env).deck.notes, "draft");
  assert.equal(parseDeck(d, env, { untrusted: true }).deck.notes, undefined);
});

test("instruction cards: links on words, to https:// or a page of this site only", () => {
  const d = def();
  d.instructions[0].links = [{ phrase: "piles", url: "https://example.org/about" }, { phrase: "Yes", url: "/make" }];
  assert.deepEqual(parseDeck(d, env).deck.instructions[0].links, d.instructions[0].links);
  assert.equal("links" in parseDeck(def(), env).deck.instructions[0], false, "none: no links field");
  for (const url of ["javascript:alert(1)", "http://example.org", "//evil.example", "mailto:a@b.c", "data:text/html,x", "https://user:pw@example.org", "/ma ke"]) {
    const b = def();
    b.instructions[0].links = [{ phrase: "piles", url }];
    assert.deepEqual(paths(parseDeck(b, env)), ["instructions[0].links[0].url"], url);
  }
});

test("the built-in instruction cards: a deck file of their own that the checker takes as it is", () => {
  const src = JSON.parse(read("built-in-cards.json"));
  const { deck, errors } = parseDeck(src, env, { untrusted: true });
  assert.deepEqual(errors, []);
  assert.equal(deck.instructions.length, src.instructions.length);
  assert.ok(deck.instructions.length > 0, "at least one");
});

test("instruction cards: a block may print in the heading's font", () => {
  const d = def();
  d.instructions[0].blocks[0].font = "heading";
  assert.equal(parseDeck(d, env).deck.instructions[0].blocks[0].font, "heading");
  d.instructions[0].blocks[0].font = "text";
  assert.equal("font" in parseDeck(d, env).deck.instructions[0].blocks[0], false, "the default is dropped");
  d.instructions[0].blocks[0].font = "Comic Sans";
  assert.deepEqual(paths(parseDeck(d, env)), ["instructions[0].blocks[0].font"]);
});

test("the notice card: a deck file of its own with one card, that the checker takes as it is", () => {
  const src = JSON.parse(read("notice-card.json"));
  const { deck, errors } = parseDeck(src, env, { untrusted: true });
  assert.deepEqual(errors, []);
  assert.equal(deck.instructions.length, 1);
});

test("swatches: a deck without them gets heading and body; ids are checked, amounts clamped, zeros dropped", () => {
  const d = def();
  delete d.press.swatches;
  assert.deepEqual(parseDeck(d, env).deck.press.swatches, [{ id: "heading", name: "heading", inks: { 0: 1 } }, { id: "body", name: "body", inks: { 1: 1 } }]);
  d.press.swatches = [{ id: "accent", name: "accent", inks: { 0: 0.6, 2: 3, 3: 0 } }];
  assert.deepEqual(parseDeck(d, env).deck.press.swatches, [{ id: "accent", name: "accent", inks: { 0: 0.6, 2: 1 } }]);
  d.press.swatches = [{ id: "Bad id", name: "x", inks: {} }, { id: "a", name: "a", inks: { 7: 1 } }, { id: "a", name: "", inks: {} }];
  assert.deepEqual(paths(parseDeck(d, env)), ["press.swatches[0].id", "press.swatches[1].inks.7", "press.swatches[2].id", "press.swatches[2].name"]);
  d.press.swatches = Array.from({ length: LIMITS.swatches + 1 }, (_, i) => ({ id: "s" + i, name: "s", inks: {} }));
  assert.deepEqual(paths(parseDeck(d, env)), ["press.swatches"]);
});

test("an instruction card's heading and blocks name a swatch by id; one the deck lacks is kept (it prints in the default)", () => {
  const d = def();
  d.instructions = [{ heading: "Hi", headingSwatch: "accent", blocks: [{ type: "text", text: "x", swatch: "body" }], tips: [] }];
  const c = parseDeck(d, env).deck.instructions[0];
  assert.equal(c.headingSwatch, "accent");
  assert.equal(c.blocks[0].swatch, "body");
  d.instructions[0].headingSwatch = 3;
  assert.deepEqual(paths(parseDeck(d, env)), ["instructions[0].headingSwatch"]);
});
