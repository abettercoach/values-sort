import { test } from "node:test";
import assert from "node:assert/strict";
import { tidy, covers, toggle, follow, dropLines } from "../public/make-marks.mjs";

test("tidy: sorted, joined, nothing empty", () => {
  assert.deepEqual(tidy([[5, 8], [0, 2], [2, 3], [7, 9], [4, 4]]), [[0, 3], [5, 9]]);
});

test("toggle: on, then off again; off in the middle of a longer range splits it", () => {
  let r = toggle([], 2, 6);
  assert.deepEqual(r, [[2, 6]]);
  assert.ok(covers(r, 3, 5));
  assert.deepEqual(toggle(r, 3, 5), [[2, 3], [5, 6]]);
  assert.deepEqual(toggle(r, 2, 6), []);
  assert.deepEqual(toggle(r, 5, 9), [[2, 9]], "partly covered: all of it on");
});

test("follow: typing before, inside and just after a range", () => {
  const t = "take a card";
  const r = [[5, 6]]; // "a"
  assert.deepEqual(follow(r, t, "now take a card"), [[9, 10]], "typed before: it moves along");
  assert.deepEqual(follow([[0, 4]], t, "takeX a card"), [[0, 4]], "typed just after: not bold");
  assert.deepEqual(follow([[0, 4]], t, "taXke a card"), [[0, 5]], "typed inside: bold");
  assert.deepEqual(follow([[5, 6]], t, "take card"), [], "its words deleted: gone");
  assert.deepEqual(follow([[7, 11]], t, "take one card"), [[9, 13]], "a word before it replaced");
});

test("dropLines: a list's empty lines taken out, the ranges after them move up", () => {
  const lines = ["one", "", "three"];
  assert.deepEqual(dropLines([[5, 10]], lines, [true, false, true]), [[4, 9]]);
  assert.deepEqual(dropLines([[0, 3]], lines, [true, false, true]), [[0, 3]]);
});
