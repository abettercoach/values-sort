// The card editor's tools in a real browser: turning, zoom and pan, picking several, copies with
// option, and the layers list (drag to reorder, rename).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, newPage, openDefaultDeck, editValue, savedDeck, cardPoint, saved, notice } from "./helpers.mjs";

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
  // It turns about the middle of its frame: the middle of the selection's outline.
  const sheet = await page.locator("#e-sheet").boundingBox();
  const pts = (await page.getAttribute("#e-over polygon.sel", "points")).split(" ").map((p) => p.split(",").map(Number));
  const c = { x: sheet.x + pts.reduce((t, p) => t + p[0], 0) / 4, y: sheet.y + pts.reduce((t, p) => t + p[1], 0) / 4 };
  const knob = await page.locator("#e-over .knob").boundingBox();
  const from = { x: knob.x + knob.width / 2, y: knob.y + knob.height / 2 };
  await page.keyboard.down("Shift");
  await drag(page, from, { x: c.x + 150, y: c.y + 4 }); // a quarter turn, clockwise
  await page.keyboard.up("Shift");
  await saved(page);
  const turned = (await itemsOf(page)).find((o) => o.text === "ability");
  assert.equal(turned.rotate, 90);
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

test("words are easy to pick: small ones, spaced ones, ones over a background", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  // Where each word's line prints, in card units, measured by the press as the editor does.
  const words = await page.evaluate(async () => {
    const m = await import("/make-print.mjs");
    const deck = JSON.parse(localStorage["values-sort-maker-1"]).decks.at(-1).deck;
    const sk = await new Promise((ok) => new p5((s) => { s.setup = () => { s.createCanvas(100, 100, s.WEBGL); ok(s); }; }));
    const art = riso.artwork(m.newPress(sk, deck.press, 100, 100));
    const out = [];
    deck.values.forEach((v, n) => v.card.items[0].items.forEach((o) => {
      if (o.type !== "text") return;
      const l = art.layoutText(o)?.[0];
      if (!l) return;
      const size = (o.size ?? 16) * (o.stretch?.[1] ?? 1);
      const lx = o.x + l.x + l.width / 2, ly = o.y + l.y - size * 0.27, cx = o.x + o.w / 2, cy = o.y + o.h / 2, a = ((o.rotate ?? 0) * Math.PI) / 180;
      out.push({ n, text: o.text, top: size * 0.75 - size * 0.27, x: cx + (lx - cx) * Math.cos(a) - (ly - cy) * Math.sin(a), y: cy + (lx - cx) * Math.sin(a) + (ly - cy) * Math.cos(a), width: l.width });
    }));
    return out;
  });
  const tried = ["adventure", "ambition", "achievement", "being the best", "belonging"];
  let at = -1;
  for (const w of words.filter((w) => tried.includes(w.text))) {
    if (w.n !== at) {
      if (at >= 0) { await page.click("#e-back"); await page.waitForSelector("#editor", { state: "hidden" }); }
      await editValue(page, w.n); at = w.n;
    }
    for (const dx of [0, w.width * 0.31, -w.width * 0.37]) { // the middle, and two points along the line (between letters, often)
      await clickCard(page, -40, 180); // bare paper: nothing picked
      await clickCard(page, w.x + dx, w.y);
      const picked = await page.$("#e-panel textarea") ? await page.inputValue("#e-panel textarea") : null;
      assert.equal(picked, w.text, `a click on “${w.text}” at ${Math.round(dx)} from its middle`);
    }
    // Just above the word's letters (a near miss, 4 px on screen): still the word.
    const [, , k] = (await page.getAttribute("#e-sheet", "data-view")).split(" ").map(Number);
    await clickCard(page, -40, 180);
    await clickCard(page, w.x, w.y - w.top - 4 / k);
    assert.equal(await page.$("#e-panel textarea") ? await page.inputValue("#e-panel textarea") : null, w.text, `a click just above “${w.text}”`);
  }
  assert.deepEqual(page.errors, []);
});

test("a word in a group: a click picks the group, ⌘-click the word", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, 0); // accountability: both its words are in a group
  await clickCard(page, 180, 200);
  assert.equal(await page.$("#e-panel textarea"), null, "the group");
  await clickCard(page, -40, 180);
  await page.keyboard.down("Meta");
  await clickCard(page, 180, 200);
  await page.keyboard.up("Meta");
  assert.equal(await page.inputValue("#e-panel textarea"), "ACCOUNTABILITY");
  assert.deepEqual(page.errors, []);
});

test("knockout and the ink modes have tooltips", async () => {
  const page = await newPage(app.browser);
  await open(page);
  await clickCard(page, 250, 190);
  await page.hover("#e-panel .etoggle:has-text('knock out')");
  await page.waitForSelector("#e-tip:not([hidden])", { timeout: 600 }); // quickly: well before the browser's own
  assert.match(await page.textContent("#e-tip"), /Clears the other inks/);
  await page.hover("#e-panel .echips button:text-is('invert')");
  await page.waitForFunction(() => /Flips its own ink/.test(document.getElementById("e-tip").textContent), null, { timeout: 600 });
  assert.equal(await page.getAttribute("#e-panel .echips button:text-is('invert')", "title"), null, "no browser tooltip on top");
  assert.deepEqual(page.errors, []);
});

test("a group: one box around it, and its corners scale everything in it", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, 0); // accountability: its words are in a group
  await clickCard(page, 180, 200);
  const handles = await page.$$("#e-over .handle");
  assert.equal(handles.length, 4, "four corners to scale from");
  const g0 = (await savedDeck(page)).values[0].card.items[0].items[1];
  const br = await handles[2].boundingBox(), tl = await handles[0].boundingBox();
  const from = { x: br.x + br.width / 2, y: br.y + br.height / 2 };
  const to = { x: tl.x + (from.x - tl.x) * 0.5 + 5, y: tl.y + (from.y - tl.y) * 0.5 + 5 }; // about half the size, from the top-left
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
  await page.mouse.up();
  await saved(page);
  const g1 = (await savedDeck(page)).values[0].card.items[0].items[1];
  const ratio = g1.items[0].size / g0.items[0].size;
  assert.ok(ratio > 0.4 && ratio < 0.6, `the words scaled with it (${ratio})`);
  assert.ok(Math.abs(g1.items[1].size / g0.items[1].size - ratio) < 0.02, "both by the same amount");
  assert.deepEqual(page.errors, []);
});

test("a click anywhere inside a word's letters picks it, between letters too", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  await editValue(page, 5); // ambition: small, widely spaced letters at the bottom
  const w = (await savedDeck(page)).values[5].card.items[0].items.find((o) => o.text === "ambition");
  for (let x = 40; x <= 320; x += 25) {
    await clickCard(page, -40, 180);
    const lx = 180 + (x - 180) * 0.75; // inside the word's width (it's centred)
    await clickCard(page, lx, w.y + w.h * 0.45);
    const picked = (await page.$("#e-panel textarea")) ? await page.inputValue("#e-panel textarea") : null;
    assert.equal(picked, "ambition", `a click at x ${Math.round(lx)}`);
  }
  assert.deepEqual(page.errors, []);
});

// A text's outline is its frame (where its lines wrap), with a handle on each corner and on its left and
// right sides. The frame is always exactly as tall as its lines. Plain drags resize the frame, the type as it
// is; option on a corner scales the type with it, stretching it (the height sets the size, the width the
// stretch across), and option-shift evenly. The opposite corner or side stays.
const centre = async (h) => { const b = await h.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const zoomOut = async (page) => { await page.keyboard.press("Control+-"); await page.keyboard.press("Control+-"); await page.waitForTimeout(300); };
const dragTo = async (page, from, to) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
  await page.mouse.up();
};
const ability = async (page) => (await itemsOf(page)).find((o) => /^ability/.test(o.text));
const handlesOf = async (page) => Promise.all((await page.$$("#e-over .handle")).map(centre));
const near = (a, b, d = 3) => Math.hypot(a.x - b.x, a.y - b.y) < d;
/** Opens "ability" and selects it, zoomed out so its whole frame is in view: handles 0–3 its corners (top left,
 *  top right, bottom right, bottom left), 4 its right side, 5 its left. */
async function openAbility() {
  const page = await newPage(app.browser);
  await open(page);
  await clickCard(page, 250, 190);
  await zoomOut(page);
  return page;
}

test("a text: its outline is its frame, with a handle on each corner and on its left and right", async () => {
  const page = await openAbility();
  assert.equal((await page.$$("#e-over polygon.sel")).length, 1, "one outline: the frame");
  const sheet = await page.locator("#e-sheet").boundingBox();
  const f = (await page.getAttribute("#e-over polygon.sel", "points")).split(" ").map((p) => p.split(",").map(Number));
  const mid = (i) => [(f[i][0] + f[(i + 1) % 4][0]) / 2, (f[i][1] + f[(i + 1) % 4][1]) / 2];
  const at = [...f, mid(1), mid(3)];
  const hs = await handlesOf(page);
  assert.equal(hs.length, 6);
  for (const [i, c] of hs.entries()) assert.ok(Math.hypot(c.x - sheet.x - at[i][0], c.y - sheet.y - at[i][1]) < 1, `handle ${i} is on the frame`);
  assert.deepEqual(page.errors, []);
});

test("drag a text's corner: the frame resizes, the type as it is, as tall as its lines; the opposite corner stays", async () => {
  const page = await openAbility();
  const a0 = await ability(page);
  let hs = await handlesOf(page);
  await dragTo(page, hs[2], { x: hs[2].x + 40, y: hs[2].y + 60 }); // the bottom right: wider (and down, which the lines decide)
  await saved(page);
  const a1 = await ability(page);
  assert.equal(a1.size, a0.size, "same size");
  assert.equal(a1.stretch, a0.stretch, "not stretched");
  assert.ok(a1.w > a0.w, `wider (${a0.w} to ${a1.w})`);
  const hs1 = await handlesOf(page);
  assert.ok(near(hs1[0], hs[0]), "the top left stayed");
  // From a top corner: the bottom edge stays.
  hs = hs1;
  await dragTo(page, hs[0], { x: hs[0].x - 30, y: hs[0].y - 50 });
  await saved(page);
  const a2 = await ability(page);
  assert.equal(a2.h, a1.h, "the height is its lines', wherever it's dragged");
  assert.ok(near((await handlesOf(page))[2], hs[2]), "the bottom right stayed");
  assert.deepEqual(page.errors, []);
});

test("drag a text's side: narrower, the type as it is, the other side stays", async () => {
  const page = await openAbility();
  const a0 = await ability(page);
  const hs = await handlesOf(page);
  await dragTo(page, hs[4], { x: hs[4].x - (hs[4].x - hs[5].x) * 0.25, y: hs[4].y });
  await saved(page);
  const a1 = await ability(page);
  assert.equal(a1.size, a0.size, "same size");
  assert.ok(a1.w < a0.w * 0.85, `narrower (${a0.w} to ${a1.w})`);
  assert.ok(near((await handlesOf(page))[5], hs[5]), "the left side stayed");
  assert.deepEqual(page.errors, []);
});

test("option-drag a text's corner: the letters stretch with the frame, and back", async () => {
  const page = await openAbility();
  const a0 = await ability(page);
  const hs = await handlesOf(page), wide = hs[1].x - hs[0].x;
  await page.keyboard.down("Alt");
  await dragTo(page, hs[3], { x: hs[3].x - wide * 0.3, y: hs[3].y }); // the bottom left: wider only (the frame's right is off the view)
  await page.keyboard.up("Alt");
  await saved(page);
  const a1 = await ability(page);
  assert.ok(Math.abs(a1.size - a0.size) <= 0.5, `the height, and so the size, as it was (${a0.size} to ${a1.size})`);
  assert.ok(a1.stretch?.[0] > 1.2, `stretched across (${JSON.stringify(a1.stretch)})`);
  const hs1 = await handlesOf(page);
  assert.ok(near(hs1[1], hs[1]), "the top right stayed");
  // And back: as it was.
  await page.keyboard.down("Alt");
  await dragTo(page, hs1[3], { x: hs[3].x, y: hs1[3].y });
  await page.keyboard.up("Alt");
  await saved(page);
  const a2 = await ability(page);
  assert.ok(!a2.stretch || Math.abs(a2.stretch[0] - 1) < 0.03, `back unstretched (${JSON.stringify(a2.stretch)})`);
  assert.ok(Math.abs(a2.w - a0.w) < 2, `back to its width (${a0.w}, ${a2.w})`);
  assert.equal(await notice(page), null);
  assert.deepEqual(page.errors, []);
});

test("option-shift-drag a text's corner: the type scales evenly, never stretched", async () => {
  const page = await openAbility();
  const a0 = await ability(page);
  const hs = await handlesOf(page);
  await page.keyboard.down("Alt"); await page.keyboard.down("Shift");
  await dragTo(page, hs[2], { x: (hs[0].x + hs[2].x) / 2, y: hs[2].y }); // sideways, to half the width
  await page.keyboard.up("Shift"); await page.keyboard.up("Alt");
  await saved(page);
  const a1 = await ability(page);
  const k = a1.size / a0.size;
  assert.ok(k > 0.4 && k < 0.6, `the type about halved (${k})`);
  assert.equal(a1.stretch, a0.stretch, "not stretched");
  assert.ok(Math.abs(a1.w / a0.w - k) < 0.05, "the frame with it");
  assert.ok(near((await handlesOf(page))[0], hs[0]), "the top left stayed");
  assert.deepEqual(page.errors, []);
});

test("the frame is as tall as its lines both ways: stretch down from the panel and back", async () => {
  const page = await openAbility();
  const field = page.locator("#e-panel .eslider:has-text('stretch down') input[type=number]");
  const set = async (v) => { await field.fill(String(v)); await field.press("Tab"); await saved(page); return (await ability(page)).h; };
  await set(1.5); // a change: the frame fits its lines from here
  const h1 = await set(1), h2 = await set(2), h1again = await set(1);
  assert.ok(h2 > h1 * 1.5, `taller, stretched (${h1} to ${h2})`);
  assert.equal(h1again, h1, "and back");
  assert.deepEqual(page.errors, []);
});

test("the frame is as tall as its lines both ways: a line typed and taken away", async () => {
  const page = await openAbility();
  const typeThen = async (keys) => {
    await page.keyboard.press("Escape"); await clickCard(page, 250, 190); // selected
    await page.keyboard.press("Enter"); // typing, everything selected
    await page.keyboard.press("End");
    for (const k of keys) await page.keyboard.press(k);
    await page.keyboard.press("Escape"); await saved(page);
    return (await ability(page)).h;
  };
  const h1 = await typeThen(["Space", "Backspace"]); // the same words: its height as it was
  const h2 = await typeThen(["Enter", "x"]);
  const h1again = await typeThen(["Backspace", "Backspace"]);
  assert.ok(h2 > h1, `a line taller (${h1} to ${h2})`);
  assert.ok(Math.abs(h1again - h1) < 0.01, `and back (${h1again})`);
  assert.deepEqual(page.errors, []);
});

test("draw a shape: it's on the card as you drag; shift: a square or a circle; option: from its middle", async () => {
  const page = await newPage(app.browser);
  await open(page);
  const last = async () => (await itemsOf(page)).at(-1);
  // A box: on the card, selected, mid-drag.
  await page.click("[data-tool=rect]");
  let a = await cardPoint(page, 30, 30), b = await cardPoint(page, 110, 70);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6);
  assert.equal((await page.$$("#e-over polygon.sel")).length, 1, "there, and selected, before letting go");
  await page.keyboard.down("Shift"); await page.mouse.move(b.x, b.y + 1); // shift: a square
  await page.mouse.up(); await page.keyboard.up("Shift");
  await saved(page);
  let o = await last();
  assert.equal(o.type, "rect");
  assert.ok(Math.abs(o.w - o.h) < 0.01 && Math.abs(o.w - 80) < 3 && Math.abs(o.x - 30) < 3, `a square (${o.w} x ${o.h})`);
  // An oval, shift and option: a circle round where the drag began.
  await page.click("[data-tool=ellipse]");
  a = await cardPoint(page, 200, 120); b = await cardPoint(page, 230, 180);
  await page.keyboard.down("Shift"); await page.keyboard.down("Alt");
  await drag(page, a, b);
  await page.keyboard.up("Alt"); await page.keyboard.up("Shift");
  await saved(page);
  o = await last();
  assert.equal(o.type, "ellipse");
  assert.ok(Math.abs(o.w - o.h) < 0.01 && Math.abs(o.w - 120) < 4, `a circle (${o.w} x ${o.h})`);
  assert.ok(Math.abs(o.x + o.w / 2 - 200) < 2 && Math.abs(o.y + o.h / 2 - 120) < 2, "round where it began");
  // A click with a tool: one its default size.
  await page.click("[data-tool=rect]");
  const c = await cardPoint(page, 40, 250);
  await page.mouse.click(c.x, c.y);
  await saved(page);
  o = await last();
  assert.deepEqual([o.type, o.w, o.h], ["rect", 120, 120]);
  assert.deepEqual(page.errors, []);
});

test("type on the card: the word double-clicked, keys, a new line (the frame grows), one undo step", async () => {
  const page = await newPage(app.browser);
  await open(page);
  const a0 = (await itemsOf(page)).find((o) => o.text === "ability");
  const p = await cardPoint(page, 250, 190);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(".e-typing");
  assert.deepEqual(await page.$eval(".e-typing", (t) => [t.value, t.selectionStart, t.selectionEnd, document.activeElement === t]), ["ability", 0, 7, true], "the word selected");
  await page.keyboard.type("calm");
  await page.keyboard.press("Enter");
  await page.keyboard.type("and kind");
  await page.keyboard.press("Shift+ArrowLeft"); await page.keyboard.press("Shift+ArrowLeft"); await page.keyboard.press("Shift+ArrowLeft"); await page.keyboard.press("Shift+ArrowLeft");
  assert.deepEqual(await page.$eval(".e-typing", (t) => [t.value, t.selectionStart, t.selectionEnd]), ["calm\nand kind", 9, 13]);
  await page.keyboard.press("Escape");
  assert.equal((await page.$$(".e-typing")).length, 0, "done typing");
  await saved(page);
  const a1 = (await itemsOf(page)).find((o) => o.text === "calm\nand kind");
  assert.ok(a1, "kept");
  assert.equal(a1.size, a0.size, "the type as it was");
  assert.ok(a1.h > a0.h, `the frame grew for the second line (${a0.h} to ${a1.h})`);
  assert.ok(Math.abs(a1.y - a0.y) < 0.5, "downward, from its top");
  await page.keyboard.press("Meta+z");
  await saved(page);
  assert.ok((await itemsOf(page)).some((o) => o.text === "ability" && o.h === a0.h), "one undo: all of it");
  // Option-click after typing still makes a copy.
  const n = (await itemsOf(page)).length;
  await page.keyboard.down("Alt"); await page.mouse.click(p.x, p.y); await page.keyboard.up("Alt");
  await saved(page);
  assert.equal((await itemsOf(page)).length, n + 1, "a copy");
  assert.deepEqual(page.errors, []);
});

test("typing, a press elsewhere ends it first; a click on the selected text puts the caret there", async () => {
  const page = await newPage(app.browser);
  await open(page);
  const p = await cardPoint(page, 250, 190);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(".e-typing");
  await page.keyboard.press("End"); await page.keyboard.type("x");
  await clickCard(page, 60, 320); // the weave
  assert.equal((await page.$$(".e-typing")).length, 0, "done typing");
  await saved(page);
  assert.ok((await itemsOf(page)).some((o) => o.text === "abilityx"), "kept");
  await clickCard(page, 250, 190); // selects it
  const q = await cardPoint(page, 250, 190);
  await page.mouse.click(q.x, q.y); // again: typing, the caret there
  await page.waitForSelector(".e-typing");
  assert.deepEqual(await page.$eval(".e-typing", (t) => [t.selectionStart === t.selectionEnd, document.activeElement === t]), [true, true]);
  assert.deepEqual(page.errors, []);
});

test("a text's width, from the panel: where its lines wrap", async () => {
  const page = await newPage(app.browser);
  await open(page);
  await clickCard(page, 250, 190);
  const a0 = (await itemsOf(page)).find((o) => o.text === "ability");
  const width = page.locator("#e-panel .eslider:has-text('width') input[type=number]");
  await width.fill("80"); await width.press("Tab");
  await saved(page);
  const a1 = (await itemsOf(page)).find((o) => o.text === "ability");
  assert.deepEqual([a1.w, a1.size], [80, a0.size]);
  assert.deepEqual(page.errors, []);
});

test("the side arrows line up with the card, on a big screen too", async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 2560, height: 1600 }]) {
    const page = await newPage(app.browser);
    await page.setViewportSize(viewport);
    await open(page);
    const a = await cardPoint(page, 0, 180), b = await cardPoint(page, 360, 180);
    for (const id of ["#e-prev", "#e-next"]) {
      const r = await page.locator(id).boundingBox();
      assert.ok(Math.abs(r.y + r.height / 2 - a.y) < 2, `${id} at the card's middle (${viewport.width}×${viewport.height})`);
      const g = await page.locator(`${id} svg`).boundingBox();
      assert.ok(Math.abs(g.x + g.width / 2 - (r.x + r.width / 2)) < 1 && Math.abs(g.y + g.height / 2 - (r.y + r.height / 2)) < 1, `${id}'s arrow in the middle of its button`);
    }
    const prev = await page.locator("#e-prev").boundingBox(), next = await page.locator("#e-next").boundingBox();
    assert.ok(Math.abs(a.x - (prev.x + prev.width) - (next.x - b.x)) < 2, "the card is midway between them");
    assert.deepEqual(page.errors, []);
  }
});

test("duplicate a value: a copy of its card, with the new word in the old one's place", async () => {
  const page = await newPage(app.browser);
  await openDefaultDeck(page, app.url);
  const BELONGING = 10;
  await page.hover(`.vcard >> nth=${BELONGING}`);
  await page.click(`.vcard >> nth=${BELONGING} >> .tbtn.duplicate`);
  assert.ok(await page.$eval(`.vcard >> nth=${BELONGING}`, (t) => t.classList.contains("held")), "the card stays lifted under the pointer");
  // The copy's word: in the card editor, with nothing on the card picked.
  await page.hover(`.vcard >> nth=${BELONGING + 1}`);
  await page.click(`.vcard >> nth=${BELONGING + 1} >> .tbtn.edit`);
  await page.waitForSelector("#editor:not([hidden])");
  await page.fill("#e-panel input.eword", "kindness");
  await page.press("#e-panel input.eword", "Tab");
  await saved(page);
  const { values } = await savedDeck(page);
  const [a, b] = [values[BELONGING], values[BELONGING + 1]];
  assert.deepEqual([a.word, b.word], ["belonging", "kindness"]);
  assert.notEqual(a.id, b.id);
  const words = (v) => v.card.items[0].items.filter((o) => o.type === "text").map((o) => o.text);
  assert.deepEqual([words(a), words(b)], [["belonging"], ["kindness"]]);
  assert.equal(b.card.items[0].items.length, a.card.items[0].items.length, "the same design");
  assert.deepEqual(page.errors, []);
});

test("copy on one card, paste on another (in place), and on the same card (a little down and right)", async () => {
  const page = await newPage(app.browser);
  await open(page); // adaptability
  await clickCard(page, 250, 190);
  const ability = (await itemsOf(page)).find((o) => o.text === "ability");
  await page.keyboard.press("Meta+c");
  await page.click("#e-next"); // adventure
  await page.keyboard.press("Meta+v");
  await saved(page);
  let deck = await savedDeck(page);
  const pasted = deck.values[ADAPTABILITY + 1].card.items[0].items.at(-1);
  assert.deepEqual([pasted.text, pasted.x, pasted.y], ["ability", ability.x, ability.y]);
  await page.click("#e-prev");
  await page.keyboard.press("Meta+v");
  await saved(page);
  const again = (await itemsOf(page)).at(-1);
  assert.deepEqual([again.text, again.x, again.y], ["ability", ability.x + 10, ability.y + 10]);
  assert.equal(await notice(page), null);
  assert.deepEqual(page.errors, []);
});
