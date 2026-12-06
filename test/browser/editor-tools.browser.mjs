// The card editor's tools in a real browser: turning, zoom and pan, picking several, copies with
// option, and the layers list (drag to reorder, rename).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, newPage, openDefaultDeck, editValue, savedDeck, cardPoint, saved } from "./helpers.mjs";

let app;
before(async () => { app = await start(); });
after(async () => { await app?.stop(); });

const ADAPTABILITY = 2; // three objects: the weave, "adapt" and "ability" (around (250, 190))
const itemsOf = async (page) => (await savedDeck(page)).values[ADAPTABILITY].card.items[0].items;
const selectedRows = (page) => page.$$eval(".elayer.on .lname", (n) => n.map((x) => x.textContent));
async function open(page) {
  await openDefaultDeck(page, app.url);
  await editValue(page, ADAPTABILITY);
}
async function clickCard(page, x, y, opts) { const p = await cardPoint(page, x, y); await page.mouse.click(p.x, p.y, opts); }
async function drag(page, from, to, steps = 10) {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  await page.mouse.up();
}

test("turn with the knob; shift turns in steps of 15°", async () => {
  const page = await newPage(app.browser);
  await open(page);
  await clickCard(page, 250, 190);
  const a = (await itemsOf(page)).find((o) => o.text === "ability");
  const c = await cardPoint(page, a.x + a.w / 2, a.y + a.h / 2);
  const knob = await page.locator("#e-over .knob").boundingBox();
  const from = { x: knob.x + knob.width / 2, y: knob.y + knob.height / 2 };
  await page.keyboard.down("Shift");
  await drag(page, from, { x: c.x + 150, y: c.y + 4 }); // a quarter turn, clockwise
  await page.keyboard.up("Shift");
  await saved(page);
  const turned = (await itemsOf(page)).find((o) => o.text === "ability");
  assert.equal(turned.rotate, 90);
  assert.ok(Math.abs(turned.x + turned.w / 2 - (a.x + a.w / 2)) < 0.5, "it turned about its middle");
  assert.deepEqual(page.errors, []);
});

test("zoom in and out, pan, and a click still lands on what's under it", async () => {
  const page = await newPage(app.browser);
  await open(page);
  await page.keyboard.press("Meta+=");
  await page.keyboard.press("Meta+=");
  assert.equal(await page.textContent("#e-zoom"), "156%");
  const sheet = await page.locator("#e-sheet").boundingBox();
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
  await page.mouse.wheel(120, 60); // scrolling moves around
  await page.waitForTimeout(200);
  await clickCard(page, 250, 190);
  assert.equal(await page.inputValue("#e-panel textarea"), "ability");
  await page.keyboard.down("Space");
  const p = await cardPoint(page, 100, 100);
  await drag(page, p, { x: p.x - 80, y: p.y - 40 });
  await page.keyboard.up("Space");
  assert.equal(await page.inputValue("#e-panel textarea"), "ability", "space + drag moves the view, not the word");
  await page.click("#e-zoom");
  assert.equal(await page.textContent("#e-zoom"), "100%");
  await clickCard(page, 250, 190);
  assert.equal(await page.inputValue("#e-panel textarea"), "ability");
  assert.deepEqual(page.errors, []);
});

test("pick several: a marquee from beside the card, and shift-click", async () => {
  const page = await newPage(app.browser);
  await open(page);
  await page.click("#e-tabs [data-tab=layers]");
  await drag(page, await cardPoint(page, -30, -30), await cardPoint(page, 380, 380));
  assert.equal((await selectedRows(page)).length, 3);
  await drag(page, await cardPoint(page, -60, 380), await cardPoint(page, -20, 420)); // bare paper: nothing
  assert.deepEqual(await selectedRows(page), []);
  await clickCard(page, 250, 190);
  await page.keyboard.down("Shift");
  await clickCard(page, 85, 140); // "adapt"
  assert.deepEqual((await selectedRows(page)).sort(), ["“ability”", "“adapt”"]);
  await clickCard(page, 85, 140); // and off again
  await page.keyboard.up("Shift");
  assert.deepEqual(await selectedRows(page), ["“ability”"]);
  assert.deepEqual(page.errors, []);
});

test("option-drag takes a copy; option-click leaves one just beside", async () => {
  const page = await newPage(app.browser);
  await open(page);
  const a0 = (await itemsOf(page)).find((o) => o.text === "ability");
  await page.keyboard.down("Alt");
  await drag(page, await cardPoint(page, 250, 190), await cardPoint(page, 250, 290));
  await page.keyboard.up("Alt");
  await saved(page);
  let items = await itemsOf(page), copies = items.filter((o) => o.text === "ability");
  assert.equal(copies.length, 2);
  assert.equal(copies[0].y, a0.y, "the original stays");
  assert.ok(Math.abs(copies[1].y - (a0.y + 100)) < 6, "the copy moved");
  await page.keyboard.down("Alt");
  await clickCard(page, 250, 290);
  await page.keyboard.up("Alt");
  await saved(page);
  items = await itemsOf(page);
  assert.equal(items.filter((o) => o.text === "ability").length, 3);
  assert.deepEqual(page.errors, []);
});

test("layers: drag one to move it, double-click a name to rename it", async () => {
  const page = await newPage(app.browser);
  await open(page);
  await page.click("#e-tabs [data-tab=layers]");
  const rows = page.locator(".elayer");
  assert.deepEqual(await page.$$eval(".elayer .lname", (n) => n.map((x) => x.textContent)), ["“ability”", "“adapt”", "box"]);
  const first = await rows.nth(0).boundingBox(), last = await rows.nth(2).boundingBox();
  await drag(page, { x: first.x + 60, y: first.y + first.height / 2 }, { x: last.x + 60, y: last.y + last.height * 0.85 });
  await saved(page);
  assert.deepEqual((await itemsOf(page)).map((o) => o.text ?? o.type), ["ability", "rect", "adapt"]);
  await page.dblclick(".elayer >> nth=0 >> .lname");
  await page.keyboard.type("the stem");
  await page.keyboard.press("Enter");
  await saved(page);
  assert.equal((await itemsOf(page)).at(-1).name, "the stem");
  assert.equal(await page.textContent(".elayer >> nth=0 >> .lname"), "the stem");
  await page.keyboard.press("Meta+z"); await saved(page);
  assert.equal((await itemsOf(page)).at(-1).name, undefined);
  assert.deepEqual(page.errors, []);
});
