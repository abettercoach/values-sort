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
  await press(page, 3, "show");
  await saved(page);
  assert.equal((await savedDeck(page)).values[3].hidden, false);

  await press(page, 3, "duplicate");
  await page.keyboard.type("kindness"); // the copy's word is ready to type
  await page.keyboard.press("Tab");
  await saved(page);
  let vs = (await savedDeck(page)).values;
  assert.deepEqual([vs.length, vs[4].word], [v0.length + 1, "kindness"]);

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
