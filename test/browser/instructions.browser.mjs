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
  assert.equal(await page.textContent('#e-tabs [data-tab="style"]'), "card", "a lone card tab");
  assert.ok(!(await page.isVisible("#e-tabs [data-tab=layers]")), "no layers tab");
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
  // Select "three piles" in the first block, then "+ tip".
  await block(page, 0).evaluate((a) => { const i = a.value.indexOf("three piles"); a.focus(); a.setSelectionRange(i, i + "three piles".length); });
  await page.click("#e-panel .etools button[data-mark=tip]");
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
  await page.click("#e-panel .etools button[data-mark=tip]");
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
  await page.click("#e-panel .etools button[data-mark=tip]");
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
  assert.deepEqual(ins, [ins0[0], ...ins0.slice(2)]);
  assert.equal(await page.isVisible("#editor"), false, "the editor didn't open");
  assert.deepEqual(page.errors, []);
});

/** Drags one tile over another, in steps, as a person would. */
async function dragOnto(page, from, onto) {
  const a = await page.locator(from).boundingBox(), b = await page.locator(onto).boundingBox();
  const p = { x: a.x + a.width / 2, y: a.y + a.height / 2 }, q = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(p.x + ((q.x - p.x) * i) / 12, p.y + ((q.y - p.y) * i) / 12);
  await page.mouse.up();
}

test("the strip: the cover and instruction cards on their own, never with the values", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  const ts = await page.$$eval(".ecard[data-t]", (b) => b.map((x) => x.dataset.t));
  assert.deepEqual(ts, ["cover", "ins:0", "ins:1", "ins:2", "ins:3"]);
  assert.equal(await page.textContent("#e-count"), "2 of 5");
  await page.click("#e-next"); await page.click("#e-next"); await page.click("#e-next");
  assert.equal(await page.textContent("#e-name"), "instruction card 4");
  assert.ok(await page.isDisabled("#e-next"), "the last instruction card is the end of the row");
  assert.deepEqual(page.errors, []);
});

test("drag to reorder: instruction cards on the band", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await page.waitForSelector('[data-face="ins:2"].printed', { timeout: 30000 });
  const ins0 = (await savedDeck(page)).instructions;
  await dragOnto(page, '[data-face="ins:0"]', '[data-face="ins:2"]');
  await saved(page);
  assert.deepEqual((await savedDeck(page)).instructions, [ins0[1], ins0[2], ins0[0], ...ins0.slice(3)]);
  assert.equal(await page.isVisible("#editor"), false, "a drag doesn't open the card");
  assert.deepEqual(page.errors, []);
});

test("drag to reorder in the strip: instruction cards (the one being edited goes with its card), and values", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  const ins0 = (await savedDeck(page)).instructions;
  await dragOnto(page, '.ecard[data-t="ins:0"]', '.ecard[data-t="ins:1"]');
  await saved(page);
  assert.deepEqual((await savedDeck(page)).instructions, [ins0[1], ins0[0], ...ins0.slice(2)]);
  assert.equal(await page.textContent("#e-name"), "instruction card 2", "still editing the card that moved");
  assert.equal(await page.inputValue('#e-panel textarea[data-block="0"]'), ins0[0].blocks[0].text);
  await page.click("#e-back");
  await page.waitForSelector("#editor", { state: "hidden" });
  await page.dblclick(".vcard >> nth=0");
  await page.waitForSelector("#editor:not([hidden])");
  const words0 = (await savedDeck(page)).values.map((v) => v.word);
  const ids = await page.$$eval(".ecard[data-t]", (b) => b.map((x) => x.dataset.t));
  await dragOnto(page, `.ecard[data-t="${ids[2]}"]`, `.ecard[data-t="${ids[0]}"]`);
  await saved(page);
  const words = (await savedDeck(page)).values.map((v) => v.word);
  assert.deepEqual(words, [words0[2], words0[0], words0[1], ...words0.slice(3)]);
  assert.equal(await page.textContent("#e-name"), words0[0], "still editing the same value");
  assert.deepEqual(page.errors, []);
});

test("one toolbar: it acts on the block the cursor is in (size, align, space above), or the heading", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  const tools = "#e-panel .etools";
  const pick = (label, n) => page.click(`${tools} .echips:has(> span:text-is("${label}")) button >> nth=${n}`);
  await block(page, 0).click();
  assert.equal(await page.textContent(`${tools} .sub`), "block 1");
  await pick("size", 3); // L
  await pick("align", 1); // centre
  await pick("space above", 0); // none
  assert.equal(await block(page, 0).evaluate((a) => a === document.activeElement), true, "the block keeps the cursor");
  await page.click("#e-panel input.eheading");
  assert.equal(await page.textContent(`${tools} .sub`), "the heading");
  assert.equal(await page.locator(`${tools} .echips`).count(), 2, "the heading: size and align only");
  await pick("size", 1); // S
  await pick("align", 2); // right
  await page.click('#e-panel button[title="words sit in the middle"]');
  await saved(page);
  const c = (await savedDeck(page)).instructions[0];
  assert.deepEqual([c.blocks[0].size, c.blocks[0].align, c.blocks[0].space], ["large", "center", "none"]);
  assert.deepEqual([c.headingSize, c.headingAlign, c.place], ["small", "right", "center"]);
  await page.click("#e-panel input.eheading");
  await pick("size", 0); // XS
  await saved(page);
  assert.equal((await savedDeck(page)).instructions[0].headingSize, "xsmall");
  // Back to the defaults: the fields go.
  await block(page, 0).click();
  await pick("size", 2); await pick("align", 0); await pick("space above", 2);
  await saved(page);
  const d = (await savedDeck(page)).instructions[0].blocks[0];
  assert.deepEqual([d.size, d.align, d.space], [undefined, undefined, undefined]);
  assert.deepEqual(page.errors, []);
});

test("bold and italic on selected words; they stay on their words as the text around them changes", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  const text = await block(page, 0).inputValue(), w = "three piles", at = text.indexOf(w);
  await block(page, 0).evaluate((a, [s, e]) => { a.focus(); a.setSelectionRange(s, e); }, [at, at + w.length]);
  await page.click('#e-panel .etools button[data-mark="bold"]');
  assert.ok(await page.$eval('#e-panel .etools button[data-mark="bold"]', (b) => b.classList.contains("on")), "B shows the words are bold");
  await page.keyboard.press("Meta+i");
  // Typing at the start of the block: the bold words move along with their text.
  await block(page, 0).evaluate((a) => a.setSelectionRange(0, 0));
  await page.keyboard.type("Now: ");
  await block(page, 0).press("Tab");
  await saved(page);
  const b = (await savedDeck(page)).instructions[0].blocks[0];
  const s = b.text.indexOf(w);
  assert.deepEqual([b.bold, b.italic], [[[s, s + w.length]], [[s, s + w.length]]]);
  // B again on the same words: no longer bold.
  await block(page, 0).evaluate((a, [s, e]) => { a.focus(); a.setSelectionRange(s, e); }, [s, s + w.length]);
  await page.click('#e-panel .etools button[data-mark="bold"]');
  await block(page, 0).press("Tab");
  await saved(page);
  assert.equal((await savedDeck(page)).instructions[0].blocks[0].bold, undefined);
  assert.deepEqual(page.errors, []);
});

test("too much text for the card: it's made smaller, and past that the panel says so", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  await block(page, 0).fill("Sort each card into one of three piles. ".repeat(6));
  assert.equal(await page.isVisible("#e-panel .hint:has-text('more here than fits')"), false, "made smaller, it fits");
  await block(page, 0).fill("Sort each card into one of three piles. ".repeat(20));
  assert.equal(await page.isVisible("#e-panel .hint:has-text('more here than fits')"), true, "shown as it's typed");
  assert.deepEqual(page.errors, []);
});

test("swatches: a new one in the press tab, the heading printed in it, then deleted (the heading goes back to the default)", async () => {
  const page = await newPage(app.browser);
  await openCard(page, 0);
  await page.click('#e-tabs button[data-tab="press"]');
  assert.deepEqual(await page.$$eval("#e-panel .eswatchname", (xs) => xs.map((x) => x.value)), ["heading", "body"]);
  await page.click("#e-panel button:text-is('+ swatch')");
  await page.fill('#e-panel input[aria-label="swatch 3: pass 3"] >> xpath=following-sibling::input', "100");
  await page.press('#e-panel input[aria-label="swatch 3: pass 3"] >> xpath=following-sibling::input', "Tab");
  await saved(page);
  const sw = (await savedDeck(page)).press.swatches[2];
  assert.deepEqual([sw.name, sw.inks], ["swatch 3", { 0: 1, 2: 1 }]);

  await page.click('#e-tabs button[data-tab="style"]');
  await page.click("#e-panel input.eheading");
  await page.click("#e-panel .eswatchpick .efont-btn");
  assert.ok(await page.isVisible("#e-panel .efont-opt:has-text('swatch 3') .eswatch"), "each option has its still");
  await page.click("#e-panel .efont-opt:has-text('swatch 3')");
  await saved(page);
  assert.equal((await savedDeck(page)).instructions[0].headingSwatch, sw.id);

  await page.click('#e-tabs button[data-tab="press"]');
  await page.click("#e-panel button:text-is('delete swatch')");
  assert.match(await page.textContent("#e-panel button.sure"), /1 card/);
  await page.click("#e-panel button.sure");
  await saved(page);
  assert.equal((await savedDeck(page)).press.swatches.length, 2);
  await page.click('#e-tabs button[data-tab="style"]');
  await page.click("#e-panel input.eheading");
  assert.match(await page.textContent("#e-panel .eswatchpick .efont-btn"), /default \(heading\)/);
  assert.deepEqual(page.errors, []);
});
