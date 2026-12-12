// Every editor control and every arrange action, tried on every card of the decks we ship: the card
// must still parse (as the editor prints it, and as a public deck is read), and the deck must still
// save. A control's value must read back as it was set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { parseDeck } from "../public/deck.mjs";
import { CONTROLS, samples } from "../public/make-card-controls.mjs";
import * as E from "../public/make-card-edit.mjs";

const pub = new URL("../public/", import.meta.url);
const read = (f) => readFileSync(new URL(f, pub), "utf8");
const ctx = { console };
ctx.globalThis = ctx;
createContext(ctx);
runInContext(read("riso-strands.js"), ctx);
runInContext(read("riso-strands-artwork.js"), ctx);
const artwork = ctx.riso.artwork;
const env = { artwork, inks: Object.keys(ctx.riso.inks), papers: Object.keys(ctx.riso.papers) };

const decks = ["default", "blue-pink"].map((n) => JSON.parse(read(`decks/${n}.json`)));
const cards = decks.flatMap((d) => [["cover", d.cover], ...d.values.map((v) => [v.word, v.card])]).filter(([, c]) => c);

/** Why a card doesn't parse, or null. */
function problem(card) {
  for (const untrusted of [false, true]) {
    const r = artwork.parse(card, { untrusted });
    if (!r.artwork) return `${untrusted ? "untrusted: " : ""}${r.errors.map((e) => `${e.path}: ${e.message}`).join("; ")}`;
  }
  return null;
}
/** One object of each kind on a card (and the card's frame), with its path. */
function someObjects(card) {
  const seen = new Map([["frame", [0]]]);
  for (const { path, o } of E.layers(card)) {
    const k = o.type + (o.type === "text" ? "" : o.pattern ? ":pattern" : "") + (typeof Object.values(o.inks ?? {})[0] === "object" ? ":fade" : "") + (o.swatch === "paper" ? ":paper" : "");
    if (!seen.has(k)) seen.set(k, path);
  }
  for (const tool of ["text", "rect", "ellipse", "line"]) seen.set("new " + tool, null);
  return [...seen.entries()];
}

test("the decks we ship parse to begin with", () => {
  for (const [name, card] of cards) assert.equal(problem(card), null, name);
});

test("every control, every value, on every kind of object on every card: the card still parses", () => {
  const failures = [];
  for (const [name, original] of cards) {
    for (const [kind, path0] of someObjects(original)) {
      for (const c of CONTROLS) {
        for (const v of samples(c)) {
          const card = structuredClone(original);
          const path = path0 ?? E.add(card, E.newObject(kind.slice(4), 20, 20, 120, 90));
          const o = E.at(card, path), cx = { card, drums: 4 };
          if (!c.applies(o, cx)) continue;
          c.set(o, v, cx);
          const why = problem(card);
          if (why) { failures.push(`${name} · ${kind} · ${c.id} = ${JSON.stringify(v).slice(0, 20)}: ${why}`); continue; }
          // It reads back as set (brought inside the control's range).
          if (c.kind === "slider" && Number.isFinite(+v) && v !== "" && c.applies(o, cx)) {
            const want = Math.min(c.max, Math.max(c.min, +v)), got = c.get(o, cx);
            if (Math.abs(got - want) > 0.011 && !(c.id.startsWith("ink") || c.id === "fadeTo")) failures.push(`${name} · ${kind} · ${c.id} = ${v}: reads back ${got}, not ${want}`);
          }
          if (c.kind === "choice" && c.options.some(([x]) => x === v) && c.applies(o, cx) && String(c.get(o, cx)) !== String(v)) failures.push(`${name} · ${kind} · ${c.id} = ${v}: reads back ${c.get(o, cx)}`);
        }
      }
    }
  }
  assert.deepEqual(failures.slice(0, 20), []);
});

test("an ink's amount and its fade read back as set", () => {
  const card = structuredClone(cards[0][1]);
  const path = E.add(card, E.newObject("rect", 0, 0, 100, 100));
  const o = E.at(card, path), cx = { card, drums: 4 }, C = Object.fromEntries(CONTROLS.map((c) => [c.id, c]));
  C.ink2.set(o, 0.6, cx);
  C.fade.set(o, true, cx);
  C.fadeTo.set(o, 0.25, cx);
  assert.equal(C.ink2.get(o, cx), 0.6);
  assert.equal(C.ink0.get(o, cx), 1);
  assert.equal(C.fadeTo.get(o, cx), 0.25);
  C.fill.set(o, "paper", cx);
  assert.equal(C.ink0.applies(o, cx), false);
  C.fill.set(o, "inks", cx);
  assert.equal(C.ink0.get(o, cx), 1);
  assert.equal(problem(card), null);
});

test("every arrange action on every card: the card still parses", () => {
  const failures = [];
  const actions = {
    ...Object.fromEntries(["left", "center", "right", "top", "middle", "bottom"].flatMap((h) => [[`align ${h}`, (c, ps) => E.align(c, ps, h, false)], [`align ${h} to card`, (c, ps) => E.align(c, ps, h, true)]])),
    "spread across": (c, ps) => E.spread(c, ps, true),
    "spread down": (c, ps) => E.spread(c, ps, false),
    "spread across the card": (c, ps) => E.spread(c, ps, true, undefined, true),
    "mirror across": (c, ps) => E.mirror(c, ps, true),
    "mirror down": (c, ps) => E.mirror(c, ps, false),
    "mirror each": (c, ps) => ps.forEach((p) => E.mirror(c, [p], true)),
    ...Object.fromEntries(["front", "back", "toFront", "toBack"].map((w) => [`order ${w}`, (c, ps) => E.reorder(c, ps, w)])),
    group: (c, ps) => E.group(c, ps),
    "group, ungroup": (c, ps) => { const g = E.group(c, ps); if (g) E.ungroup(c, g); },
    duplicate: (c, ps) => E.duplicate(c, ps),
    remove: (c, ps) => E.remove(c, ps),
    "remove all": (c) => E.remove(c, E.layers(c).filter((l) => l.path.length === 2).map((l) => l.path)),
    "move far": (c, ps) => ps.forEach((p) => E.moveBy(E.at(c, p), 2000, -2000)),
    "resize tiny": (c, ps) => ps.forEach((p) => { const o = E.at(c, p); if (o.w != null && o.type !== "group") E.resize(o, { x: o.x, y: o.y }, { x: o.x, y: o.y }); }),
    "hide all while editing": (c) => Object.assign(c, E.viewCard(c, () => true)),
    "turn about the middle": (c, ps) => ps.forEach((p) => { const o = E.at(c, p), m = E.centerOf(o); if (m) E.rotateBy(o, 37.5, m.x, m.y); }),
    "turn together": (c, ps) => { const m = E.centerOf({ type: "group", items: ps.map((p) => E.at(c, p)) }); ps.forEach((p) => E.rotateBy(E.at(c, p), -200, m.x, m.y)); },
    "move layers to the bottom": (c, ps) => E.moveTo(c, ps, [0], 0),
    "move layers into a group": (c, ps) => { const g = E.layers(c).find((l) => l.o.type === "group"); if (g) E.moveTo(c, ps, g.path, 0); },
    "scale up": (c, ps) => ps.forEach((p) => E.scaleBy(E.at(c, p), 3.7, 0, 0)),
    "scale down": (c, ps) => ps.forEach((p) => E.scaleBy(E.at(c, p), 0.05, 180, 180)),
    "fit text": (c, ps) => ps.forEach((p) => { const o = E.at(c, p); const from = structuredClone(o); if (o.w) { o.w *= 9; o.h *= 0.2; } E.fitText(o, from); }),
    rename: (c, ps) => ps.forEach((p, i) => E.rename(E.at(c, p), i % 2 ? "" : "a name ".repeat(20))),
  };
  for (const [name, original] of cards) {
    const top = E.layers(original).filter((l) => l.path.length === 2).map((l) => l.path);
    const picks = [top.slice(0, 1), top.slice(0, 3), top];
    for (const [act, fn] of Object.entries(actions)) {
      for (const ps of picks) {
        if (!ps.length) continue;
        const card = structuredClone(original);
        fn(card, ps.map((p) => [...p]));
        const why = problem(card);
        if (why) failures.push(`${name} · ${act} · ${ps.length}: ${why}`);
      }
    }
    // Masks: each box, oval or triangle in a group, made a mask and back.
    for (const { path, o } of E.layers(original)) {
      if (!E.MASKABLE.has(o.type) || path.length < 3) continue;
      const card = structuredClone(original);
      if (!E.makeMask(card, path)) continue;
      let why = problem(card);
      if (why) failures.push(`${name} · mask ${path}: ${why}`);
      E.unmask(card, path.slice(0, -1), E.at(card, path.slice(0, -1)).mask.length - 1);
      why = problem(card);
      if (why) failures.push(`${name} · unmask ${path}: ${why}`);
    }
  }
  assert.deepEqual(failures.slice(0, 20), []);
});

test("a deck with every card edited still saves", () => {
  const deck = structuredClone(decks[0]);
  for (const v of deck.values) {
    const o = E.newObject("text", 10, 10, 200, 60);
    for (const c of CONTROLS) if (c.applies(o, { card: v.card, drums: 4 })) c.set(o, samples(c)[1], { card: v.card, drums: 4 });
    E.add(v.card, o);
  }
  const { deck: ok, errors } = parseDeck(deck, env);
  assert.ok(ok, JSON.stringify(errors?.slice(0, 3)));
});

test("knockout and the ink modes explain themselves", () => {
  const C = Object.fromEntries(CONTROLS.map((c) => [c.id, c]));
  assert.match(C.knockout.tip, /other inks/);
  for (const [, , tip] of C.mode.options) assert.ok(tip?.length > 10);
});
