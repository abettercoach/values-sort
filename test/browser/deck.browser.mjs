// The deck screen in a real browser: a value tile's buttons (on hover).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, newPage, openDefaultDeck, savedDeck, saved } from "./helpers.mjs";

let app;
before(async () => { app = await start(); });
after(async () => { await app?.stop(); });

const tile = (n) => `.vcard >> nth=${n}`;
async function press(page, n, kind) {
  await page.hover(tile(n));
  await page.click(`.vcard >> nth=${n} >> .tbtn.${kind}`);
}

test("a value tile's buttons: hide and show, duplicate, remove (after asking), edit", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  const v0 = (await savedDeck(page)).values;

  await press(page, 3, "hide");
  await saved(page);
  assert.equal((await savedDeck(page)).values[3].hidden, true);
  const lifted = await page.$eval(".vcard >> nth=3", (t) => getComputedStyle(t).transform);
  assert.notEqual(lifted, "none", "the card stays lifted: it doesn't snap back under the pointer");
  await press(page, 3, "show");
  await saved(page);
  assert.equal((await savedDeck(page)).values[3].hidden, false);

  await press(page, 3, "duplicate");
  await saved(page);
  let vs = (await savedDeck(page)).values;
  assert.deepEqual([vs.length, vs[4].word, vs[4].card], [v0.length + 1, v0[3].word, v0[3].card]);

  await press(page, 4, "remove");
  await page.click(".popup:not([hidden]) button:text-is('keep it')");
  await saved(page);
  assert.equal((await savedDeck(page)).values.length, v0.length + 1);
  await press(page, 4, "remove");
  await page.click(".popup:not([hidden]) button:text-is('remove')");
  await saved(page);
  vs = (await savedDeck(page)).values;
  assert.deepEqual(vs.map((v) => v.word), v0.map((v) => v.word));

  assert.equal(await page.isVisible("#editor"), false, "no button opened the editor by accident");
  await press(page, 2, "edit");
  await page.waitForSelector("#editor:not([hidden])");
  assert.equal(await page.textContent("#e-name"), v0[2].word);
  assert.deepEqual(page.errors, []);
});

test("no bottom bar: a click on a card opens nothing; + new value opens its card with the word ready", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await page.click(".vcard >> nth=0");
  assert.equal(await page.$("#strip"), null);
  assert.equal(await page.isVisible("#editor"), false);
  const n0 = (await savedDeck(page)).values.length;
  await page.click("#grid .vnew");
  await page.waitForSelector("#editor:not([hidden])");
  await page.keyboard.type("courage"); // the word field has the focus, its text selected
  await page.keyboard.press("Tab");
  await page.fill("#e-panel textarea.emeaning", "doing what's right while afraid");
  await page.press("#e-panel textarea.emeaning", "Tab");
  await saved(page);
  const v = (await savedDeck(page)).values.at(-1);
  assert.equal((await savedDeck(page)).values.length, n0 + 1);
  assert.deepEqual([v.word, v.meaning], ["courage", "doing what's right while afraid"]);
  assert.equal(v.card.items[0].items[0].text, "courage", "a plain card follows its word");
  assert.equal(await page.textContent("#e-name"), "courage");
  assert.deepEqual(page.errors, []);
});

test("the word, in the card's style: on a designed card, the word on the card follows it", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await page.dblclick(".vcard >> nth=10"); // belonging
  await page.waitForSelector("#editor:not([hidden])");
  await page.fill("#e-panel input.eword", "togetherness");
  await page.press("#e-panel input.eword", "Tab");
  await saved(page);
  const v = (await savedDeck(page)).values[10];
  assert.equal(v.word, "togetherness");
  assert.ok(v.card.items[0].items.some((o) => o.text === "togetherness"), "the word on the card changed too");
  assert.deepEqual(page.errors, []);
});

test("the card tab: a value's hidden switch, with its word and meaning", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await page.dblclick(".vcard >> nth=2");
  await page.waitForSelector("#editor:not([hidden])");
  assert.equal(await page.textContent('#e-tabs button[data-tab="style"]'), "card");
  await page.check("#e-panel label.etoggle:has-text('hidden in play') input");
  await saved(page);
  assert.equal((await savedDeck(page)).values[2].hidden, true);
  await page.uncheck("#e-panel label.etoggle:has-text('hidden in play') input");
  await saved(page);
  assert.equal((await savedDeck(page)).values[2].hidden, false);
  await page.click('#e-tabs button[data-tab="layers"]');
  await page.click("#e-panel .elayer .lname >> nth=0");
  assert.equal(await page.textContent('#e-tabs button[data-tab="style"]'), "style", "with something picked, the tab is its style");
  assert.deepEqual(page.errors, []);
});

test("duplicate this deck: a new deck of yours, the same cards, named as a copy, opened; the first unchanged", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  const first = await savedDeck(page), hash = await page.evaluate(() => location.hash);
  await page.click("#deck-more");
  await page.click("#m-copy");
  await page.waitForFunction((h) => location.hash !== h && location.hash.startsWith("#deck/"), hash);
  await saved(page);
  const decks = await page.evaluate(() => JSON.parse(localStorage["values-sort-maker-1"]).decks.map((m) => m.deck));
  assert.equal(decks.length, 2);
  const [copy, orig] = decks;
  assert.equal(copy.name, `${first.name} copy`);
  assert.deepEqual(copy.values, first.values);
  assert.deepEqual(orig, first);
  assert.equal(await page.textContent("#deck-name"), copy.name);
});
