// The card editor in a real browser: each test opens a fresh copy of the default deck, edits a card
// as a person would (pointer, keys, the panel), and checks what this browser saved.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, newPage, openDefaultDeck, editValue, savedDeck, cardPoint, notice, saved } from "./helpers.mjs";

let app;
before(async () => { app = await start(); });
after(async () => { await app?.stop(); });

const ADAPTABILITY = 2; // its "ability" prints around (250, 190) on the card
const ability = (deck) => deck.values[ADAPTABILITY].card.items[0].items.find((o) => o.text === "ability");
const panelSections = (page) => page.$$eval("#e-panel section > .caps", (n) => n.map((x) => x.textContent));
const drag = async (page, from, to) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
  await page.mouse.up();
};

test("select a word on the card, move it, undo and redo", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
  const at = await cardPoint(page, 250, 190);
  await page.mouse.click(at.x, at.y);
  assert.ok((await panelSections(page)).includes("text"), "the word is selected");
  assert.equal(await page.inputValue("#e-panel textarea"), "ability");
  const x0 = ability(await savedDeck(page)).x;
  await drag(page, at, await cardPoint(page, 290, 190));
  await saved(page);
  assert.ok(Math.abs(ability(await savedDeck(page)).x - (x0 + 40)) < 8, "moved about 40 to the right");
  await page.keyboard.press("Meta+z"); await saved(page);
  assert.equal(ability(await savedDeck(page)).x, x0);
  await page.keyboard.press("Meta+Shift+z"); await saved(page);
  assert.ok(ability(await savedDeck(page)).x > x0 + 30);
  assert.deepEqual(page.errors, []);
});

test("every text setting saves, and a box drawn after them shows on the card", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
  const at = await cardPoint(page, 250, 190);
  await page.mouse.click(at.x, at.y);
  for (const label of ["in the middle", "at the top", "in the middle", "align center", "align right"]) await page.click(`#e-panel .echips.icons button[aria-label="${label}"]`);
  await page.check("#e-panel .etoggle:has-text('italic') input");
  await page.check("#e-panel .etoggle:has-text('capitals') input");
  await page.click("#e-panel .efont-btn");
  await page.click("#e-panel .efont-opt:text-is('Zorzal')");
  const outline = page.locator("#e-panel .eslider:has-text('outline only') input[type=number]");
  await outline.fill("3"); await outline.press("Tab");
  const size = page.locator("#e-panel .eslider:has-text('size') input[type=number]");
  await size.fill("99999"); await size.press("Tab"); // past the end: brought back to the largest size
  await saved(page);
  assert.equal(await notice(page), null, "no notice that a change couldn't be saved");
  const a = ability(await savedDeck(page));
  assert.deepEqual([a.verticalAlign, a.align, a.italic, a.caps, a.font, a.outline?.width, a.size], ["middle", "right", true, true, "Zorzal", 3, 400]);

  // The box: drawn, it's on the card (a click there picks it) and in the saved card.
  await page.click("[data-tool=rect]");
  await drag(page, await cardPoint(page, 30, 30), await cardPoint(page, 110, 100));
  await page.mouse.click((await cardPoint(page, 200, 330)).x, (await cardPoint(page, 200, 330)).y); // pick something else
  const inBox = await cardPoint(page, 70, 65);
  await page.mouse.click(inBox.x, inBox.y);
  assert.ok((await panelSections(page)).includes("shape"), "a click on the box picks it");
  await saved(page);
  const items = (await savedDeck(page)).values[ADAPTABILITY].card.items[0].items;
  assert.equal(items.at(-1).type, "rect");
  assert.ok(Math.abs(items.at(-1).x - 30) < 3 && Math.abs(items.at(-1).w - 80) < 3);
  assert.deepEqual(page.errors, []);
});

test("duplicate the card open from the strip: a copy just after it, opened, its edits included", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
  const n = (await savedDeck(page)).values.length;
  // An edit first: the copy has it.
  const p = await cardPoint(page, 250, 190);
  await drag(page, p, { x: p.x - 20, y: p.y + 10 });
  await page.click(".ecard-acts button[aria-label^='duplicate']");
  await saved(page);
  const deck = await savedDeck(page);
  assert.equal(deck.values.length, n + 1);
  const [orig, copy] = deck.values.slice(ADAPTABILITY, ADAPTABILITY + 2);
  assert.deepEqual(copy.card, orig.card, "the same card, the edit too");
  assert.equal(copy.word, orig.word);
  assert.notEqual(copy.id, orig.id);
  assert.equal(await page.getAttribute("#e-cards .ecard.on", "data-t"), copy.id, "the copy is open");
  // The cover has no duplicate: there's one cover.
  await page.click("#e-back");
  await page.waitForSelector("#editor", { state: "hidden" });
  await page.dblclick("[data-face=cover]");
  await page.waitForSelector("#editor:not([hidden])");
  assert.equal((await page.$$(".ecard-acts button[aria-label^='duplicate']")).length, 0);
  // An instruction card: its copy just after it.
  const m = (await savedDeck(page)).instructions.length;
  await page.click("#e-cards .ecard[data-t='ins:0']");
  await page.click(".ecard-acts button[aria-label^='duplicate']");
  await saved(page);
  const ins = (await savedDeck(page)).instructions;
  assert.equal(ins.length, m + 1);
  assert.deepEqual(ins[1], ins[0]);
  assert.equal(await page.getAttribute("#e-cards .ecard.on", "data-t"), "ins:1");
  assert.deepEqual(page.errors, []);
});

test("the font menu: every font by kind, each in its own face; keys move and pick; the library prints", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
  const p = await cardPoint(page, 250, 190);
  await page.mouse.click(p.x, p.y);
  await page.click("#e-panel .efont-btn");
  const kinds = await page.$$eval(".efont-list .caps", (n) => n.map((x) => x.textContent));
  assert.deepEqual(kinds, ["serif", "sans", "handwritten", "display", "mono"]);
  const faces = await page.$$eval(".efont-opt", (n) => n.map((x) => [x.textContent, getComputedStyle(x).fontFamily]));
  assert.ok(faces.length >= 40, `${faces.length} fonts`);
  for (const [name, family] of faces) assert.equal(family.replace(/"/g, ""), name, `${name} shows in its own face`);
  // The one in use is marked and has the focus; down, and Enter picks the next.
  const now = await page.$eval(".efont-opt.on", (x) => [x.textContent, document.activeElement === x]);
  assert.deepEqual(now, [ability(await savedDeck(page)).font ?? "Space Grotesk", true]);
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await saved(page);
  const next = faces[faces.findIndex(([n]) => n === now[0]) + 1][0];
  assert.equal(ability(await savedDeck(page)).font, next);
  assert.equal((await page.$$(".efont-list")).length, 0, "closed");
  // Escape closes it, and doesn't leave the card.
  await page.click("#e-panel .efont-btn");
  await page.keyboard.press("Escape");
  assert.equal((await page.$$(".efont-list")).length, 0);
  assert.equal(await page.isVisible("#editor"), true);
  // A handwritten one from the library, by its first letter: picked, and loaded to print.
  await page.click("#e-panel .efont-btn");
  await page.keyboard.press("c"); // Cormorant Garamond, Crimson Pro, then Caveat…
  while ((await page.evaluate(() => document.activeElement.textContent)) !== "Caveat") await page.keyboard.press("c");
  await page.keyboard.press("Enter");
  await saved(page);
  assert.equal(ability(await savedDeck(page)).font, "Caveat");
  assert.equal(await page.evaluate(() => document.fonts.load('700 20px "Caveat"').then((f) => f.length > 0)), true);
  assert.deepEqual(page.errors, []);
});

test("delete a value's card from its editor: asked again, then gone, the next card opens", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
  const before = (await savedDeck(page)).values;
  const del = page.locator("#e-panel button[aria-label='delete this value and its card from the deck']");
  await del.click();
  assert.equal(await del.textContent(), "delete it?", "asked again first");
  assert.equal((await savedDeck(page)).values.length, before.length, "not yet");
  await del.click();
  await saved(page);
  const after = (await savedDeck(page)).values;
  assert.deepEqual(after.map((v) => v.id), before.filter((_, i) => i !== ADAPTABILITY).map((v) => v.id));
  assert.equal(await page.textContent("#e-name"), before[ADAPTABILITY + 1].word, "the next card is open");
  assert.equal(await page.isVisible("#editor"), true);
  assert.equal((await page.$$(`#e-cards .ecard[data-t='${before[ADAPTABILITY].id}']`)).length, 0, "gone from the strip");
  assert.deepEqual(page.errors, []);
});

test("delete: from the layers, and with the Delete key", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
  const count = async () => (await savedDeck(page)).values[ADAPTABILITY].card.items[0].items.length;
  await page.click("#e-tabs [data-tab=layers]");
  const n0 = (await page.$$(".elayer:not(.maskrow)")).length;
  await page.hover(".elayer >> nth=0");
  await page.click(".elayer >> nth=0 >> button.del");
  assert.equal((await page.$$(".elayer:not(.maskrow)")).length, n0 - 1);
  await saved(page);
  assert.equal(await count(), 2);
  await page.click(".elayer >> nth=0");
  await page.keyboard.press("Backspace");
  await saved(page);
  assert.equal(await count(), 1);
  await page.keyboard.press("Meta+z"); await page.keyboard.press("Meta+z"); await saved(page);
  assert.equal(await count(), 3);
  assert.deepEqual(page.errors, []);
});

test("moving between cards, editing the cover, and back to the deck", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
  assert.equal(await page.textContent("#e-name"), "adaptability");
  await page.click("#e-next");
  assert.equal(await page.textContent("#e-name"), "adventure");
  // The strip holds the values only: the cover is opened from the deck screen.
  assert.deepEqual(await page.$$eval(".ecard[data-t]", (b) => b.map((x) => x.dataset.t).filter((t) => t === "cover" || t.startsWith("ins:"))), []);
  await page.click("#e-back");
  await page.waitForSelector("#editor", { state: "hidden" });
  await page.dblclick("[data-face=cover]");
  await page.waitForSelector("#editor:not([hidden])");
  assert.equal(await page.textContent("#e-name"), "the cover");
  await page.click("[data-tool=text]");
  const p = await cardPoint(page, 60, 320);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type("made by hand");
  await page.keyboard.press("Escape"); // leaves the text
  await page.keyboard.press("Escape"); // lets go of it
  await page.keyboard.press("Escape"); // back to the deck
  await page.waitForSelector("#editor", { state: "hidden" });
  await saved(page);
  const deck = await savedDeck(page);
  assert.equal(deck.cover.items[0].items.at(-1).text, "made by hand");
  assert.deepEqual(page.errors, []);
});

test("beside the open card in the strip: + makes a new card just after it and opens it (a value, or an instruction card after the cover)", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, 2);
  const v0 = (await savedDeck(page)).values;
  assert.equal(await page.$$eval("#e-cards > *", (xs) => xs.findIndex((x) => x.classList.contains("ecard-acts")) - xs.findIndex((x) => x.classList.contains("on"))), 1, "the icons follow the open card");
  await page.click(".ecard-acts button[aria-label^='a new value']");
  await saved(page);
  const vs = (await savedDeck(page)).values;
  assert.equal(vs.length, v0.length + 1);
  assert.equal(vs[2].id, v0[2].id);
  assert.equal(await page.getAttribute("#e-cards .ecard.on", "data-t"), vs[3].id, "the new value, just after, is open");

  await page.click("#e-back");
  await page.waitForSelector("#editor", { state: "hidden" });
  await page.dblclick("[data-face=cover]");
  await page.waitForSelector("#editor:not([hidden])");
  const n = (await savedDeck(page)).instructions.length;
  await page.click(".ecard-acts button[aria-label^='a new instruction']");
  await saved(page);
  assert.equal((await savedDeck(page)).instructions.length, n + 1);
  assert.equal(await page.getAttribute("#e-cards .ecard.on", "data-t"), "ins:0", "the new card, first after the cover, is open");
  assert.deepEqual(page.errors, []);
});
