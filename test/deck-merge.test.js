import { test } from "node:test";
import assert from "node:assert/strict";
import { merge3, assign, same } from "../public/deck-merge.mjs";

const v = (id, word, extra = {}) => ({ id, word, meaning: "", ...extra });
const deck = (values, more = {}) => ({ name: "Made up", line: "a test", values, ...more });

test("changes to different things are both kept", () => {
  const base = deck([v("a", "one"), v("b", "two")]);
  const mine = deck([v("a", "uno"), v("b", "two")]);
  const theirs = deck([v("a", "one"), v("b", "two")], { name: "Renamed" });
  assert.deepEqual(merge3(base, mine, theirs), deck([v("a", "uno"), v("b", "two")], { name: "Renamed" }));
});

test("the same thing changed on both sides: mine wins", () => {
  const base = deck([v("a", "one")]);
  assert.equal(merge3(base, deck([v("a", "mine")]), deck([v("a", "theirs")])).values[0].word, "mine");
});

test("values added on both sides are all kept, each after its neighbour", () => {
  const base = deck([v("a", "1"), v("b", "2")]);
  const mine = deck([v("a", "1"), v("m", "mine"), v("b", "2")]);
  const theirs = deck([v("a", "1"), v("b", "2"), v("t", "theirs")]);
  assert.deepEqual(merge3(base, mine, theirs).values.map((x) => x.id), ["a", "m", "b", "t"]);
});

test("a value removed on one side is gone, even if the other changed it", () => {
  const base = deck([v("a", "1"), v("b", "2")]);
  const mine = deck([v("a", "1")]);
  const theirs = deck([v("a", "1"), v("b", "changed")]);
  assert.deepEqual(merge3(base, mine, theirs).values.map((x) => x.id), ["a"]);
});

test("a reorder on one side and a reword on the other", () => {
  const base = deck([v("a", "1"), v("b", "2"), v("c", "3")]);
  const mine = deck([v("c", "3"), v("a", "1"), v("b", "2")]);
  const theirs = deck([v("a", "1"), v("b", "two"), v("c", "3")]);
  const m = merge3(base, mine, theirs);
  assert.deepEqual(m.values.map((x) => x.id), ["c", "a", "b"]);
  assert.equal(m.values[2].word, "two");
});

test("a field taken out on one side stays out", () => {
  const base = deck([], { deal: "order" });
  assert.equal("deal" in merge3(base, deck([]), deck([], { deal: "order", name: "X" })), false);
});

test("assign keeps the objects that didn't change", () => {
  const t = deck([v("a", "1"), v("b", "2")]);
  const a = t.values[0], b = t.values[1];
  assign(t, deck([v("b", "two"), v("a", "1"), v("c", "3")], { deal: "order" }));
  assert.equal(t.values[1], a);
  assert.equal(t.values[0], b);
  assert.equal(b.word, "two");
  assert.ok(same(t, deck([v("b", "two"), v("a", "1"), v("c", "3")], { deal: "order" })));
});

import { editorRefusal } from "../public/deck-merge.mjs";

test("editors: may add, move, hide and change unlocked cards", () => {
  const prev = deck([v("a", "1"), v("b", "2", { locked: true })], { instructions: [{}] });
  assert.equal(editorRefusal(prev, deck([v("b", "2", { locked: true }), v("a", "one", { hidden: true }), v("c", "3")], { instructions: [{}, {}] })), null);
});

test("editors: may not remove a card, change a locked one, or lock or unlock", () => {
  const prev = deck([v("a", "1"), v("b", "2", { locked: true })], { instructions: [{}] });
  assert.match(editorRefusal(prev, deck([v("b", "2", { locked: true })], { instructions: [{}] })), /remove/);
  assert.match(editorRefusal(prev, deck([v("a", "1"), v("b", "2", { locked: true })], { instructions: [] })), /remove/);
  assert.match(editorRefusal(prev, deck([v("a", "1"), v("b", "2", { locked: true, hidden: true })], { instructions: [{}] })), /locked/);
  assert.match(editorRefusal(prev, deck([v("a", "1"), v("b", "2")], { instructions: [{}] })), /locked/);
  assert.match(editorRefusal(prev, deck([v("a", "1", { locked: true }), v("b", "2", { locked: true })], { instructions: [{}] })), /lock/);
  assert.match(editorRefusal(prev, deck([v("a", "1"), v("b", "2", { locked: true }), v("n", "new", { locked: true })], { instructions: [{}] })), /lock/);
});
