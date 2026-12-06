// Instruction cards in the maker: edited in the card editor's frame, as words (blocks of text and
// lists, and tips on phrases), printed as the board prints them.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, newPage, openDefaultDeck, savedDeck, saved } from "./helpers.mjs";

let app;
before(async () => { app = await start(); });
after(async () => { await app?.stop(); });

async function openCard(page, n) {
  await openDefaultDeck(page, app.url);
  await page.waitForSelector(`[data-face="ins:${n}"].printed`, { timeout: 30000 });
  await page.dblclick(`[data-face="ins:${n}"]`);
  await page.waitForSelector("#editor:not([hidden])");
  await page.waitForTimeout(800);
}
const block = (page, i) => page.locator(`#e-panel textarea[data-block="${i}"]`);

test("an instruction card opens in the editor, and its words save as they're typed", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  assert.equal(await page.textContent("#e-name"), "instruction card 1");
  assert.ok(!(await page.isVisible("#e-tabs")), "no style and layers tabs");
  await block(page, 0).fill("Sort each card into one of three piles.");
  await block(page, 0).press("Tab"); // leaving the field keeps it
  await saved(page);
  const deck = await savedDeck(page);
  assert.equal(deck.instructions[0].blocks[0].text, "Sort each card into one of three piles.");
  assert.deepEqual(page.errors, []);
});

test("a tip on words selected in the text; a list block", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  const tips0 = (await savedDeck(page)).instructions[0].tips.length;
  // Select "three piles" in the first block, then "add tip".
  await block(page, 0).evaluate((a) => { const i = a.value.indexOf("three piles"); a.focus(); a.setSelectionRange(i, i + "three piles".length); });
  await page.click("#e-panel button:text-is('add tip')");
  await page.keyboard.type("Yes, Maybe and No."); // the new tip's field has the focus
  await page.click("#e-panel button:text-is('+ list')");
  await block(page, 1).fill("one\ntwo");
  await block(page, 1).press("Tab");
  await saved(page);
  const card = (await savedDeck(page)).instructions[0];
  assert.equal(card.tips.length, tips0 + 1);
  assert.deepEqual(card.tips.at(-1), { phrase: "three piles", text: "Yes, Maybe and No." });
  assert.deepEqual(card.blocks[1], { type: "list", items: ["one", "two"] });
  // With nothing selected, no tip: a note says what to do.
  await page.click("#e-panel button:text-is('add tip')");
  assert.match(await page.textContent("#e-status"), /Select words/);
  assert.equal((await savedDeck(page)).instructions[0].tips.length, tips0 + 1);
  assert.deepEqual(page.errors, []);
});

test("instruction cards: a new one, moved, deleted; undo stays with the card", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  const n0 = (await savedDeck(page)).instructions.length;
  await page.click("#e-panel button:text-is('+ new card after this one')");
  assert.equal(await page.textContent("#e-name"), "instruction card 2");
  await block(page, 0).fill("A new second card.");
  await block(page, 0).press("Tab");
  await saved(page);
  let ins = (await savedDeck(page)).instructions;
  assert.equal(ins.length, n0 + 1);
  assert.equal(ins[1].blocks[0].text, "A new second card.");
  await page.click("#e-panel button:text-is('later ›')");
  assert.equal(await page.textContent("#e-name"), "instruction card 3");
  await saved(page);
  ins = (await savedDeck(page)).instructions;
  assert.equal(ins[2].blocks[0].text, "A new second card.");
  await page.click("#e-panel button:text-is('delete card')");
  await page.click("#e-panel button:text-is('delete it?')");
  await saved(page);
  ins = (await savedDeck(page)).instructions;
  assert.equal(ins.length, n0);
  assert.ok(!ins.some((c) => c.blocks[0]?.text === "A new second card."));
  assert.deepEqual(page.errors, []);
});

test("a heading in place of the number; empty, the number again", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 1);
  const heading = page.locator("#e-panel input.eheading");
  assert.equal(await heading.getAttribute("placeholder"), "2");
  await heading.fill("Notice the Shoulds");
  await heading.press("Tab");
  await saved(page);
  assert.equal((await savedDeck(page)).instructions[1].heading, "Notice the Shoulds");
  const printed = await page.evaluate(() => instructionCards.art(JSON.parse(localStorage["values-sort-maker-1"]).decks.at(-1).deck.instructions[1], 2).art.items[0].items[0].text);
  assert.equal(printed, "Notice the Shoulds");
  await heading.fill("");
  await heading.press("Tab");
  await saved(page);
  assert.equal("heading" in (await savedDeck(page)).instructions[1], false);
  assert.deepEqual(page.errors, []);
});

test("unfinished words aren't kept: an empty tip, an empty new card", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  const tips0 = (await savedDeck(page)).instructions[0].tips.length;
  await block(page, 0).evaluate((a) => { a.focus(); a.setSelectionRange(0, 4); });
  await page.click("#e-panel button:text-is('add tip')");
  await saved(page);
  assert.equal((await savedDeck(page)).instructions[0].tips.length, tips0, "a tip with no words yet isn't kept");
  assert.equal(await page.isVisible("#notice"), false, "and nothing says the deck couldn't be saved");
  assert.deepEqual(page.errors, []);
});

test("the band: a + makes a new instruction card and opens it", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  const n0 = (await savedDeck(page)).instructions.length;
  await page.click(".ins-card.add");
  await page.waitForSelector("#editor:not([hidden])");
  assert.equal(await page.textContent("#e-name"), `instruction card ${n0 + 1}`);
  await saved(page);
  assert.equal((await savedDeck(page)).instructions.length, n0 + 1);
  assert.deepEqual(page.errors, []);
});

test("the board still deals its instruction pile (it draws the cards with the same file)", async () => {
  const page = await newPage(app.browser);
  await page.goto(`${app.url}/play/default`);
  await page.waitForFunction(() => typeof instructionCards?.art === "function", null, { timeout: 15000 });
  await page.waitForTimeout(3000);
  assert.deepEqual(page.errors, []);
});

test("leaving the page mid-typing keeps what was typed", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 2);
  await block(page, 0).fill("Typed, and the page closed.");
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
  assert.equal((await savedDeck(page)).instructions[2].blocks[0].text, "Typed, and the page closed.");
  assert.deepEqual(page.errors, []);
});

test("on the band: an instruction card's × deletes it, after asking", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  const ins0 = (await savedDeck(page)).instructions;
  await page.hover('[data-face="ins:1"]');
  await page.click('[data-face="ins:1"] .del');
  await page.click(".popup:not([hidden]) button:text-is('keep it')");
  await saved(page);
  assert.equal((await savedDeck(page)).instructions.length, ins0.length, "kept");
  await page.hover('[data-face="ins:1"]');
  await page.click('[data-face="ins:1"] .del');
  await page.click(".popup:not([hidden]) button:text-is('delete')");
  await saved(page);
  const ins = (await savedDeck(page)).instructions;
  assert.deepEqual(ins, [ins0[0], ins0[2]]);
  assert.equal(await page.isVisible("#editor"), false, "the editor didn't open");
  assert.deepEqual(page.errors, []);
});
