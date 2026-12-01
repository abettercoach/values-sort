import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./card-model.test.js";

const { CardModel: M, MakerCore: K } = load("card-model.js", "maker-core.js");
const deck = JSON.parse(readFileSync(new URL("../public/cards.json", import.meta.url), "utf8"));
const card = (n) => M.clone(deck.cards.find((c) => c.n === n));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`);
const blank = () => ({ n: "x", name: "x", frame: { w: 360, h: 360 }, objects: [] });

test("a session that changes nothing gives back the same card", () => {
  const s = K.Session(card("011"));
  s.select(3); s.select(-1);
  assert.equal(s.changed(), false);
  assert.deepEqual(s.result(), card("011"));
});

test("hit: the topmost shape, by its own shape, turned, and never a mask", () => {
  const s = K.Session(blank());
  s.add("rect", { x: 100, y: 100, w: 100, h: 100, rot: 0 });
  s.add("ellipse", { x: 100, y: 100, w: 100, h: 100, rot: 0 });
  assert.equal(s.hit(150, 150), 1, "the ellipse is on top");
  assert.equal(s.hit(103, 103), 0, "the ellipse's corner is the rect underneath");
  assert.equal(s.hit(50, 50), -1);
  assert.equal(s.hit(-5, 150), -1, "off the card");
  s.add("rect", { x: 0, y: 140, w: 360, h: 20, rot: 90 });
  assert.equal(s.hit(150, 150), 1, "turned upright, the bar no longer covers the middle");
  assert.equal(s.hit(180, 40), 2);
  s.edit((o) => { o.mask = true; o.g = 1; });
  assert.equal(s.hit(180, 40), -1, "masks aren't picked");
});

test("hit: a triangle by its shape", () => {
  const s = K.Session(blank());
  s.add("tri", { x: 0, y: 0, w: 100, h: 100, rot: 0 });
  assert.equal(s.hit(50, 10), 0, "near the apex, in the middle");
  assert.equal(s.hit(10, 10), -1, "beside the apex");
  assert.equal(s.hit(5, 95), 0, "the base's corner");
});

test("resize: the opposite corner stays put, also when turned", () => {
  const b0 = { x: 100, y: 100, w: 100, h: 50, rot: 0 };
  const b = K.resized(b0, "se", 250, 200);
  assert.deepEqual([b.x, b.y, b.w, b.h], [100, 100, 150, 100]);
  const t0 = { x: 100, y: 100, w: 100, h: 50, rot: 30 };
  const o0 = { t: "rect", ...t0 }, anchor = K.handles(o0).nw;
  const t = K.resized(t0, "se", 300, 260);
  const after = K.handles({ t: "rect", ...t }).nw;
  near(after[0], anchor[0], "x"); near(after[1], anchor[1], "y");
  const side = K.resized(b0, "e", 400, 999);
  assert.deepEqual([side.y, side.h], [100, 50], "a side handle changes only its own direction");
  const ratio = K.resized(b0, "se", 400, 160, true);
  near(ratio.w / ratio.h, 2, "keeps its proportions");
  assert.ok(K.resized(b0, "se", 0, 0).w >= K.MIN, "never smaller than the minimum");
});

test("turn: from the center, snapping to 15°", () => {
  const b0 = { x: 0, y: 0, w: 100, h: 100, rot: 0 };
  near(K.turned(b0, 50, -100).rot, 0, "straight up");
  near(K.turned(b0, 200, 50).rot, 90, "to the right");
  near(K.turned(b0, 200, 40, true).rot, 90, "snapped");
});

test("a drag undoes as one step, and redo brings it back", () => {
  const s = K.Session(blank());
  s.add("rect", { x: 10, y: 10, w: 50, h: 50, rot: 0 });
  s.begin("move", 20, 20);
  for (let i = 1; i <= 10; i++) s.follow(20 + i * 5, 20);
  s.end();
  assert.equal(s.object.x, 60);
  s.undo();
  assert.equal(s.object.x, 10);
  s.undo();
  assert.equal(s.card.objects.length, 0);
  assert.equal(s.canUndo(), false);
  s.redo(); s.redo();
  assert.equal(s.object.x, 60);
});

test("a slider's stream of edits undoes as one; a new edit clears redo", () => {
  const s = K.Session(blank());
  s.add("rect", { x: 0, y: 0, w: 50, h: 50, rot: 0 });
  for (const sp of [4, 6, 8, 10]) s.edit((o) => M.setPattern(o, { style: "lines", spacing: sp }), "spacing");
  assert.equal(M.pattern(s.object).spacing, 10);
  s.undo();
  assert.equal(M.pattern(s.object), null);
  s.edit((o) => M.setKnockout(o, { on: true }));
  assert.equal(s.canRedo(), false);
});

test("restack and remove keep the selection on the right shape", () => {
  const s = K.Session(blank());
  s.add("rect", { x: 0, y: 0, w: 10, h: 10, rot: 0 });
  s.add("ellipse", { x: 0, y: 0, w: 10, h: 10, rot: 0 });
  s.select(0); s.restack(1);
  assert.equal(s.selected, 1);
  assert.equal(s.object.t, "rect");
  s.remove();
  assert.equal(s.selected, -1);
  assert.equal(JSON.stringify(s.card.objects.map((o) => o.t)), '["ellipse"]');
});
