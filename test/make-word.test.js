import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wordRuns, renameOnCard } from "../public/make-word.mjs";

const card = (...texts) => ({ items: [{ type: "frame", items: [{ type: "rect" }, ...texts.map((text) => ({ type: "text", text }))] }] });
const textsOf = (c) => c.items[0].items.filter((o) => o.type === "text").map((o) => o.text);

test("a whole word follows, in its own case", () => {
  const r = renameOnCard(card("ACCOUNTABILITY", "small print", "Accountability"), "accountability", "honesty");
  assert.equal(r.follows, true);
  assert.deepEqual(textsOf(r.card), ["HONESTY", "small print", "Honesty"]);
});

test("a split word is cut at the same letter", () => {
  const r = renameOnCard(card("adapt", "ability"), "adaptability", "flexibility");
  assert.deepEqual(textsOf(r.card), ["flexi", "bility"]);
});

test("a short new word leaves the later parts empty, and the card can start again from before", () => {
  const before = card("adapt", "ability");
  assert.deepEqual(textsOf(renameOnCard(before, "adaptability", "fun").card), ["fun", ""]);
  assert.deepEqual(textsOf(before), ["adapt", "ability"]); // untouched
  assert.deepEqual(textsOf(renameOnCard(before, "adaptability", "courageously").card), ["coura", "geously"]);
});

test("text that isn't the word stays: a letter used as a shape", () => {
  const r = renameOnCard(card("A", "achievement"), "achievement", "success");
  assert.deepEqual(textsOf(r.card), ["A", "success"]);
});

test("a card that doesn't show the word says so", () => {
  const r = renameOnCard(card("A"), "achievement", "success");
  assert.equal(r.follows, false);
  assert.deepEqual(textsOf(r.card), ["A"]);
});

test("words with spaces match across spacing", () => {
  assert.equal(wordRuns(card("BEING THE BEST"), "being the best").length, 1);
  assert.deepEqual(textsOf(renameOnCard(card("being", "the best"), "being the best", "doing my best").card), ["doing", "my best"]);
});

test("the default deck: each designed card's word is found where it shows", () => {
  const deck = JSON.parse(readFileSync(new URL("../public/decks/default.json", import.meta.url)));
  const found = Object.fromEntries(deck.values.map((v) => [v.word, wordRuns(v.card, v.word).map((r) => r.map((o) => o.text))]));
  assert.deepEqual(found.adaptability, [["adapt", "ability"]]);
  assert.deepEqual(found.achievement, [["achievement"]]);
  assert.equal(found.accountability.length, 2);
  for (const [w, runs] of Object.entries(found)) assert.ok(runs.length > 0, `${w} shows its word`);
});
