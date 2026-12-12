import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../public/make-card-edit.mjs";

const card = (...items) => ({ schema: "riso-artwork", version: 1, units: "px", items: [{ type: "frame", w: 360, h: 360, items }] });
const box = (x, y, w = 20, h = 20, type = "rect") => ({ type, x, y, w, h });

test("align: one object lines up with the card; several with each other", () => {
  const c = card(box(10, 10), box(100, 50, 40, 40));
  E.align(c, [[0, 0]], "center", false);
  assert.equal(c.items[0].items[0].x, 170);
  E.align(c, [[0, 0], [0, 1]], "top", false);
  assert.deepEqual(c.items[0].items.map((o) => o.y), [10, 10]);
  E.align(c, [[0, 0], [0, 1]], "bottom", true);
  assert.deepEqual(c.items[0].items.map((o) => o.y + o.h), [360, 360]);
});

test("spread: equal gaps between the outermost two", () => {
  const c = card(box(0, 0), box(30, 0), box(200, 0));
  E.spread(c, [[0, 0], [0, 1], [0, 2]], true);
  assert.deepEqual(c.items[0].items.map((o) => o.x), [0, 100, 200]);
});

test("order: front, back, to front, to back", () => {
  const a = box(0, 0), b = box(1, 0), d = box(2, 0);
  const c = card(a, b, d);
  assert.deepEqual(E.reorder(c, [[0, 0]], "front"), [[0, 1]]);
  assert.deepEqual(c.items[0].items, [b, a, d]);
  E.reorder(c, [[0, 1]], "toFront");
  assert.deepEqual(c.items[0].items, [b, d, a]);
  E.reorder(c, [[0, 2]], "toBack");
  assert.deepEqual(c.items[0].items, [a, b, d]);
});

test("group and ungroup keep the order and where things are", () => {
  const a = box(0, 0), b = box(1, 0), d = box(2, 0);
  const c = card(a, b, d);
  const g = E.group(c, [[0, 0], [0, 2]]);
  assert.deepEqual(g, [0, 1]);
  assert.deepEqual(c.items[0].items[0], b);
  assert.deepEqual(c.items[0].items[1].items, [a, d]);
  E.moveBy(E.at(c, g), 5, 5);
  assert.equal(a.x, 5);
  const back = E.ungroup(c, g);
  assert.equal(back.length, 2);
  assert.deepEqual(c.items[0].items, [b, a, d]);
});

test("a shape in a group becomes its mask, and back", () => {
  const circle = box(10, 10, 100, 100, "ellipse"), rings = box(0, 0, 200, 200, "ellipse");
  const c = card({ type: "group", items: [rings, circle] });
  assert.equal(E.makeMask(c, [0, 0, 1]), true);
  const g = c.items[0].items[0];
  assert.equal(g.items.length, 1);
  assert.deepEqual(g.mask, [{ type: "ellipse", x: 10, y: 10, w: 100, h: 100 }]);
  assert.equal(E.makeMask(c, [0, 0]), false); // a group isn't a shape
  assert.equal(E.unmask(c, [0, 0], 0), true);
  assert.equal(g.mask, undefined);
  assert.equal(g.items.length, 2);
});

test("only shapes in a group can be a mask", () => {
  const c = card(box(0, 0), { type: "text", x: 0, y: 0, w: 10, h: 10, text: "hi" });
  assert.equal(E.makeMask(c, [0, 0]), false);
  const g = card({ type: "group", items: [{ type: "text", x: 0, y: 0, w: 10, h: 10, text: "hi" }, box(0, 0)] });
  assert.equal(E.makeMask(g, [0, 0, 0]), false);
});

test("a turned box is measured as it prints", () => {
  const b = E.boxOf({ type: "rect", x: 0, y: 0, w: 100, h: 0, rotate: 90 });
  assert.ok(Math.abs(b.w) < 1e-9 && Math.abs(b.h - 100) < 1e-9);
});

test("layers: top first, groups opened", () => {
  const c = card(box(0, 0), { type: "group", items: [box(1, 0), box(2, 0)] });
  assert.deepEqual(E.layers(c).map((l) => [l.path.join("."), l.depth]), [["0.1", 0], ["0.1.1", 1], ["0.1.0", 1], ["0.0", 0]]);
});

test("remove takes several objects out, deepest and last first", () => {
  const c = card(box(0, 0), { type: "group", items: [box(1, 0), box(2, 0)] }, box(3, 0));
  E.remove(c, [[0, 0], [0, 1, 0], [0, 2]]);
  assert.equal(c.items[0].items.length, 1);
  assert.equal(c.items[0].items[0].items.length, 1);
});

test("turning: a box about its middle, a line's points, a group's objects about the group's middle", () => {
  const b = box(0, 0, 100, 20);
  E.rotateBy(b, 90, 50, 10);
  assert.deepEqual([b.x, b.y, b.rotate], [0, 0, 90]);
  E.rotateBy(b, 270, 50, 10);
  assert.equal(b.rotate, undefined); // a full turn: back to none
  const l = { type: "line", points: [0, 0, 10, 0] };
  E.rotateBy(l, 90, 0, 0);
  assert.deepEqual(l.points, [0, 0, 0, 10]);
  const g = { type: "group", items: [box(0, 0, 10, 10), box(90, 0, 10, 10)], mask: [{ type: "rect", x: 0, y: 0, w: 100, h: 10 }] };
  const c = E.centerOf(g);
  E.rotateBy(g, 90, c.x, c.y);
  assert.deepEqual(g.items.map((o) => [o.x, o.y, o.rotate]), [[45, -45, 90], [45, 45, 90]]);
  assert.equal(g.mask[0].rotate, 90);
});

test("moving layers: within a list, into a group, out of it; never into itself", () => {
  const a = box(0, 0), b = box(1, 0), d = box(2, 0), g = { type: "group", items: [box(3, 0)] };
  const c = card(a, b, d, g);
  assert.deepEqual(E.moveTo(c, [[0, 0]], [0], 3), [[0, 2]]); // a goes below the group
  assert.deepEqual(c.items[0].items, [b, d, a, g]);
  assert.deepEqual(E.moveTo(c, [[0, 0], [0, 1]], [0, 3], 1), [[0, 1, 1], [0, 1, 2]]); // b and d into the group, on top
  assert.deepEqual(c.items[0].items, [a, g]);
  assert.deepEqual(g.items.slice(1), [b, d]);
  assert.deepEqual(E.moveTo(c, [[0, 1, 2]], [0], 2), [[0, 2]]); // d out, on top of the card
  assert.deepEqual(E.moveTo(c, [[0, 1]], [0, 1], 0), []); // a group into itself: no
});

test("renaming a layer; an empty name takes it off", () => {
  const o = box(0, 0);
  E.rename(o, "  the   sun ");
  assert.equal(o.name, "the sun");
  E.rename(o, " ");
  assert.equal(o.name, undefined);
});

test("scaling: a group about a corner, with every length in it", () => {
  const t = { type: "text", x: 10, y: 10, w: 100, h: 40, text: "hi", size: 20, tracking: 2, outline: { width: 1 }, pattern: { kind: "lines", spacing: 6 } };
  const g = { type: "group", items: [box(0, 0, 10, 10), t, { type: "line", points: [0, 0, 10, 0], weight: 2 }], mask: [{ type: "ellipse", x: 0, y: 0, w: 100, h: 100 }] };
  E.scaleBy(g, 2, 0, 0);
  assert.deepEqual([g.items[0].x, g.items[0].w], [0, 20]);
  assert.deepEqual([t.x, t.y, t.w, t.h, t.size, t.tracking, t.outline.width, t.pattern.spacing], [20, 20, 200, 80, 40, 4, 2, 12]);
  assert.deepEqual([g.items[2].points, g.items[2].weight], [[0, 0, 20, 0], 4]);
  assert.equal(g.mask[0].w, 200);
});

test("paste: copies on top, with the colours they use", () => {
  const card = { items: [{ type: "frame", w: 360, h: 360, items: [box(0, 0, 10, 10)] }], swatches: { dark: { inks: { 0: 1 } } } };
  const from = { dark: { inks: { 1: 1 } }, soft: { inks: { 2: 0.5 } } };
  const objs = [{ ...box(5, 5, 10, 10), swatch: "dark" }, { type: "text", x: 0, y: 0, w: 50, h: 20, text: "hi", swatch: "paper", outline: { width: 1, swatch: "soft" } }];
  const paths = E.paste(card, objs, from, 10);
  assert.deepEqual(paths, [[0, 1], [0, 2]]);
  const [a, b] = paths.map((p) => E.at(card, p));
  assert.deepEqual([a.x, a.swatch, b.swatch, b.outline.swatch], [15, "dark-2", "paper", "soft"]);
  assert.deepEqual(card.swatches, { dark: { inks: { 0: 1 } }, "dark-2": { inks: { 1: 1 } }, soft: { inks: { 2: 0.5 } } });
  assert.equal(objs[0].swatch, "dark", "the originals are untouched");
});

test("a triangle's corners move and turn with it", () => {
  const tri = { type: "triangle", x: 0, y: 0, w: 10, h: 10, points: [0, 0, 10, 0, 5, 10] };
  E.moveBy(tri, 5, 1);
  assert.deepEqual(tri.points, [5, 1, 15, 1, 10, 11]);
  E.rotateBy(tri, 90, 0, 0);
  assert.deepEqual([tri.x, tri.y], [-11, 5]);
  assert.deepEqual(tri.points, [-11, 5, -1, 5, -6, 15]);
});

test("option-resize: a text's type follows its box", () => {
  const from = { type: "text", x: 0, y: 0, w: 100, h: 40, text: "hi", size: 20, tracking: 2, outline: { width: 1 } };
  const even = { ...structuredClone(from), w: 200, h: 80 };
  E.fitText(even, from);
  assert.deepEqual([even.size, even.stretch, even.tracking, even.outline.width], [40, undefined, 4, 2]);
  const wide = { ...structuredClone(from), w: 300, h: 40 };
  E.fitText(wide, from);
  assert.deepEqual([wide.size, wide.stretch, wide.tracking], [20, [3, 1], 6], "wider only: the letters widen");
  const odd = { ...structuredClone(from), stretch: [1.2, 1], w: 133, h: 53.2 };
  E.fitText(odd, { ...from, stretch: [1.2, 1] });
  assert.deepEqual(odd.stretch, [1.2, 1], "evenly: the stretch stays, though the size rounds");
  const huge = { ...structuredClone(from), w: 100, h: 4000 };
  E.fitText(huge, from);
  assert.equal(huge.size, 400, "no bigger than a card allows");
});

test("spread over the card: the same space between each and at the card's edges; across, then down", () => {
  const c = card(box(10, 10), box(40, 200));
  E.spread(c, [[0, 0], [0, 1]], true, undefined, true);
  assert.deepEqual(c.items[0].items.map((o) => o.x), [320 / 3 , 2 * 320 / 3 + 20]);
  E.spread(c, [[0, 0], [0, 1]], false, undefined, true);
  assert.deepEqual(c.items[0].items.map((o) => o.y), [320 / 3, 2 * 320 / 3 + 20]);
  const before = structuredClone(c);
  E.spread(c, [[0, 0], [0, 1]], true, undefined, true);
  assert.deepEqual(c, before, "spread again: nothing moves");
  E.spread(c, [[0, 0], [0, 1]], true); // two, not with the card: nothing to spread between
  assert.deepEqual(c, before);
});

test("the triangle tool: a triangle in the box dragged, or of the usual size on a click", () => {
  assert.deepEqual(E.newObject("triangle", 10, 20, 110, 80), { type: "triangle", x: 10, y: 20, w: 100, h: 60, inks: { 0: 1 } });
  assert.deepEqual(E.newObject("triangle", 10, 20, 11, 21), { type: "triangle", x: 10, y: 20, w: 120, h: 120, inks: { 0: 1 } });
});

test("mirror: across and down, about the selection's middle; twice is where it started", () => {
  const tri = { type: "triangle", x: 0, y: 0, w: 40, h: 20 };
  const line = { type: "line", points: [100, 0, 140, 40], weight: 2 };
  const fade = { type: "rect", x: 60, y: 0, w: 20, h: 20, inks: { 0: { from: 1, to: 0, angle: 30 } }, pattern: { kind: "lines", angle: 45 } };
  const text = { type: "text", x: 0, y: 50, w: 40, h: 20, text: "hi" };
  const c = card(tri, line, fade, text);
  const paths = [[0, 0], [0, 1], [0, 2], [0, 3]], start = structuredClone(c);
  E.mirror(c, paths, true); // the four span x 0–140: the middle is x 70
  const [t, l, f, x] = c.items[0].items;
  assert.deepEqual([t.x, t.points], [100, [120, 0, 100, 20, 140, 20]], "a triangle: its corners mirror");
  assert.deepEqual(l.points, [40, 0, 0, 40]);
  assert.deepEqual([f.x, f.inks[0].angle, f.pattern.angle], [60, 150, 135], "a fade's direction and a pattern's lines mirror");
  assert.deepEqual([x.x, x.text, x.align], [100, "hi", "right"], "text: its place mirrors, and left becomes right");
  E.mirror(c, paths, true);
  assert.deepEqual(c, { ...start, items: [{ ...start.items[0], items: [{ ...start.items[0].items[0], points: [20, 0, 40, 20, 0, 20] }, ...start.items[0].items.slice(1)] }] }, "twice across: back where it started (the triangle keeps its corners)");
  E.mirror(c, paths, false); // y 0–70: the middle is y 35
  assert.deepEqual(c.items[0].items[0].points, [20, 70, 40, 50, 0, 50], "down: the triangle's point is at the bottom");
  assert.equal(c.items[0].items[2].inks[0].angle, 330);
  E.mirror(c, paths, false);
  assert.deepEqual(c.items[0].items[1], start.items[0].items[1]);
  assert.equal(c.items[0].items[2].inks[0].angle, 30);
});

test("mirror one turned object: about its own middle, turned the other way; twice, as it was", () => {
  const c = card({ type: "rect", x: 10, y: 10, w: 40, h: 20, rotate: 15 }), start = structuredClone(c);
  E.mirror(c, [[0, 0]], true);
  assert.deepEqual([c.items[0].items[0].x, c.items[0].items[0].rotate], [10, -15]);
  E.mirror(c, [[0, 0]], true);
  assert.deepEqual(c, start);
});

test("mirror a group: what's in it and its mask, as one", () => {
  const g = { type: "group", items: [box(0, 0), box(80, 0)], mask: [{ type: "rect", x: 0, y: 0, w: 100, h: 20 }] };
  const c = card(g);
  E.mirror(c, [[0, 0]], true);
  assert.deepEqual(c.items[0].items[0].items.map((o) => o.x), [80, 0]);
  assert.deepEqual(c.items[0].items[0].mask[0].x, 0);
});

test("mirror one text: it stays in place", () => {
  const c = card({ type: "text", x: -40, y: 150, w: 440, h: 90, text: "ACHIEVEMENT", rotate: 4 }), start = structuredClone(c);
  E.mirror(c, [[0, 0]], true);
  assert.deepEqual([c.items[0].items[0].x, c.items[0].items[0].y, c.items[0].items[0].align], [-40, 150, "right"]);
  E.mirror(c, [[0, 0]], true);
  E.mirror(c, [[0, 0]], false);
  assert.deepEqual([c.items[0].items[0].x, c.items[0].items[0].y, c.items[0].items[0].rotate], [-40, 150, -4]);
  E.mirror(c, [[0, 0]], false);
  assert.deepEqual(structuredClone(c), start, "across twice and down twice: as it was");
});

test("mirror several that run off the card: about the middle of the part of the card they cover", () => {
  const bleed = { type: "rect", x: -20, y: -20, w: 400, h: 400 }, dot = box(30, 30);
  const c = card(bleed, dot);
  E.mirror(c, [[0, 0], [0, 1]], true);
  assert.deepEqual(c.items[0].items.map((o) => o.x), [-20, 310], "the bleed stays put, the dot goes to the other side");
});
