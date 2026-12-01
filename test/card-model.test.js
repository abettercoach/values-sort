import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// public/ files are browser scripts: run them in a context of their own, as a page would.
export function load(...files) {
  const ctx = vm.createContext({});
  for (const f of files) vm.runInContext(readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8"), ctx, { filename: f });
  return ctx;
}
const { CardModel: M } = load("card-model.js");
const deck = JSON.parse(readFileSync(new URL("../public/cards.json", import.meta.url), "utf8"));
const card = (n) => M.clone(deck.cards.find((c) => c.n === n));

test("every card in the deck round-trips unchanged through storage", () => {
  const all = Object.fromEntries(deck.cards.map((c) => [c.n, c]));
  const back = M.readVersions(M.writeVersions(all));
  assert.deepEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(all)));
});

test("reading stored versions leaves out anything unreadable", () => {
  assert.deepEqual({ ...M.readVersions("not json") }, {});
  assert.deepEqual({ ...M.readVersions(JSON.stringify({ format: "other", cards: { "001": card("001") } })) }, {});
  const stored = { format: M.FORMAT, cards: { "001": card("001"), bad: { objects: [{ t: "rect", x: "1" }] }, many: { objects: Array(M.LIMITS.objects + 1).fill({ t: "rect", x: 0, y: 0, w: 1, h: 1 }) } } };
  assert.deepEqual(Object.keys(M.readVersions(JSON.stringify(stored))), ["001"]);
});

test("editing one setting leaves every other field as it was", () => {
  const c = card("011"), before = M.clone(c);
  const i = c.objects.findIndex((o) => o.mask);
  const o = c.objects[i];
  M.setKnockout(o, { gap: 0.5 });
  const diff = Object.keys({ ...o, ...before.objects[i] }).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(before.objects[i][k]));
  assert.deepEqual(diff, ["trap"]);
  c.objects.forEach((x, j) => { if (j !== i) assert.deepEqual(x, before.objects[j]); });
});

test("ink pass: a swatch replaces custom amounts", () => {
  const o = card("001").objects[1];
  assert.equal(M.inkPass(o), "custom");
  M.setInkPass(o, "b");
  assert.equal(M.inkPass(o), "b");
  assert.equal(o.ink, undefined);
});

test("pattern: defaults are filled in, and changing style keeps the rest", () => {
  const o = M.newShape("rect", { x: 0, y: 0, w: 100, h: 100, rot: 0 });
  assert.equal(M.pattern(o), null);
  M.setPattern(o, { style: "lines", spacing: 12 });
  assert.deepEqual({ ...M.pattern(o) }, { style: "lines", from: 1, to: 1, angle: 45, spacing: 12, weight: 0.4, at: "c", cut: true });
  M.setPattern(o, { style: "rays", at: "nw" });
  assert.equal(M.pattern(o).spacing, 12);
  assert.equal(o.fill.at, "nw");
  M.setPattern(o, { spacing: 999 });
  assert.equal(M.pattern(o).spacing, 60, "clamped");
  M.setPattern(o, null);
  assert.equal(o.fill, undefined);
});

test("knockout gap: positive is a paper gap, stored as a negative trap", () => {
  const o = M.newShape("ellipse", { x: 0, y: 0, w: 50, h: 50, rot: 0 });
  M.setKnockout(o, { on: true, gap: 0.7 });
  assert.equal(o.ko, true);
  assert.equal(o.trap, -0.7);
  assert.deepEqual({ ...M.knockout(o) }, { on: true, gap: 0.7 });
  M.setKnockout(o, { gap: 0 });
  assert.equal("trap" in o, false);
});

test("text is capped at the package's limit, and defaults stay out of the card", () => {
  const o = M.newShape("text", { x: 0, y: 0, w: 200, h: 80, rot: 0 });
  M.setText(o, { text: "x".repeat(5000), leading: 1.25, tracking: 0, align: "left" });
  assert.equal(o.text.length, M.LIMITS.text);
  assert.equal("leading" in o || "tracking" in o || "align" in o, false);
});

test("a card can't grow past the object limit", () => {
  const c = { frame: {}, objects: [] };
  for (let i = 0; i < M.LIMITS.objects; i++) assert.equal(M.add(c, M.newShape("rect", { x: 0, y: 0, w: 5, h: 5, rot: 0 })), i);
  assert.equal(M.add(c, M.newShape("rect", { x: 0, y: 0, w: 5, h: 5, rot: 0 })), -1);
});

test("box: rotation is kept between −180 and 180, and none is left out", () => {
  const o = M.newShape("rect", { x: 0, y: 0, w: 10, h: 10, rot: 370 });
  assert.equal(o.rot, 10);
  M.setBox(o, { ...M.box(o), rot: 360 });
  assert.equal("rot" in o, false);
});
