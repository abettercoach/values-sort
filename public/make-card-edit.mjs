// Changes to a card's artwork in the card editor: plain functions on the artwork JSON (riso-artwork:
// a root frame, card.items[0], with the card's objects in it). An object is named by its path:
// [0, i] for the root frame's i-th object, [0, i, j] for the j-th object in group i, and so on.
// Each function changes the card it's given; the editor keeps a copy for undo.

export const MASKABLE = new Set(["rect", "ellipse", "triangle"]);
const D2R = Math.PI / 180;

/** The object at a path, or null. */
export function at(card, path) {
  let o = { items: card.items };
  for (const i of path) { o = o?.items?.[i]; if (!o) return null; }
  return o;
}
/** The list an object is in, and its index there. */
export function slot(card, path) {
  const parent = at(card, path.slice(0, -1)) ?? (path.length === 1 ? { items: card.items } : null);
  return { list: parent?.items ?? null, i: path[path.length - 1], parent };
}
const samePath = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const parentKey = (p) => p.slice(0, -1).join(",");

/** Moves an object (a group: everything in it, masks too) by dx, dy card units. */
export function moveBy(o, dx, dy) {
  if (!o || (!dx && !dy)) return;
  if (o.type === "group") {
    for (const c of o.items ?? []) moveBy(c, dx, dy);
    for (const m of o.mask ?? []) { m.x = (m.x ?? 0) + dx; m.y = (m.y ?? 0) + dy; }
  } else if (o.type === "line") {
    o.points = o.points.map((v, k) => v + (k % 2 ? dy : dx));
  } else {
    o.x = (o.x ?? 0) + dx; o.y = (o.y ?? 0) + dy;
    if (o.points) o.points = o.points.map((v, k) => v + (k % 2 ? dy : dx)); // a triangle's own corners
  }
}

/** Scales an object by `s` about (ox, oy), card units: where it is, its size, and every length in it
 *  (type size, spacing, outlines, corners, line weights, pattern spacing). A group scales what's in
 *  it, and its mask. */
export function scaleBy(o, s, ox, oy) {
  if (!o || !(s > 0) || s === 1) return;
  const r2 = (v) => Math.round(v * 100) / 100, sc = (v) => r2(v * s);
  const at = (v, c) => r2(c + (v - c) * s);
  const pts = (p) => p.map((v, k) => at(v, k % 2 ? oy : ox));
  const box = (b) => {
    // About its middle, so a turned box stays where it was relative to the rest.
    const cx = (b.x ?? 0) + b.w / 2, cy = (b.y ?? 0) + b.h / 2;
    b.w = sc(b.w); b.h = sc(b.h);
    b.x = r2(at(cx, ox) - b.w / 2); b.y = r2(at(cy, oy) - b.h / 2);
    if (b.corner) b.corner = sc(b.corner);
    if (b.points) b.points = pts(b.points);
  };
  if (o.type === "group") {
    for (const k of o.items ?? []) scaleBy(k, s, ox, oy);
    for (const m of o.mask ?? []) box(m);
    return;
  }
  if (o.type === "line") { o.points = pts(o.points); if (o.weight != null) o.weight = sc(o.weight); }
  else box(o);
  if (o.type === "line" && o.weight == null) o.weight = sc(1);
  for (const k of ["stroke", "size", "tracking", "inset", "overlap", "holdback"]) if (typeof o[k] === "number" && o[k]) o[k] = sc(o[k]);
  if (o.type === "text" && o.size == null) o.size = sc(16);
  if (o.outline?.width) o.outline = { ...o.outline, width: sc(o.outline.width) };
  if (o.pattern) o.pattern = { ...o.pattern, spacing: Math.max(0.5, sc(o.pattern.spacing ?? 8)) };
}

/** Turns an object by `deg` degrees about (cx, cy), card units. A group turns what's in it (the
 *  press doesn't turn groups themselves); a line turns its points. */
export function rotateBy(o, deg, cx, cy) {
  if (!o || !deg) return;
  const a = deg * D2R, c = Math.cos(a), s = Math.sin(a), r2 = (v) => Math.round(v * 100) / 100;
  const turn = (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  const turnBox = (b) => {
    const [nx, ny] = turn((b.x ?? 0) + b.w / 2, (b.y ?? 0) + b.h / 2);
    const dx = nx - b.w / 2 - (b.x ?? 0), dy = ny - b.h / 2 - (b.y ?? 0);
    if (b.points) b.points = b.points.map((v, k) => r2(v + (k % 2 ? dy : dx)));
    b.x = r2(nx - b.w / 2); b.y = r2(ny - b.h / 2);
    let r = (((b.rotate ?? 0) + deg + 180) % 360 + 360) % 360 - 180;
    r = Math.round(r * 10) / 10;
    if (r) b.rotate = r; else delete b.rotate;
  };
  if (o.type === "group") {
    for (const k of o.items ?? []) rotateBy(k, deg, cx, cy);
    for (const m of o.mask ?? []) turnBox(m);
  } else if (o.type === "line") {
    const p = [];
    for (let i = 0; i < o.points.length; i += 2) p.push(...turn(o.points[i], o.points[i + 1]).map(r2));
    o.points = p;
  } else turnBox(o);
}
/** Mirrors objects, left to right (across) or top to bottom: one in place (about the middle of its
 *  frame); several as one, about the middle of the part of the card their frames cover (a frame
 *  that runs off the card, a bleed, doesn't pull the middle off it). Where each is, its turn, its
 *  corners, its fades and pattern lines mirror. Text can't print back to front: its place and turn
 *  mirror, and its alignment (left and right swap), so its words land where they'd be; they still read. */
export function mirror(card, paths, across) {
  const objs = paths.map((p) => at(card, p)).filter(Boolean), boxes = objs.map(boxOf).filter(Boolean);
  if (!boxes.length) return;
  let u = union(boxes);
  if (objs.length > 1) {
    const c = cardBox(card), x0 = Math.max(u.x, c.x), y0 = Math.max(u.y, c.y), x1 = Math.min(u.x + u.w, c.x + c.w), y1 = Math.min(u.y + u.h, c.y + c.h);
    if (x1 > x0 && y1 > y0) u = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  for (const o of objs) mirrorObj(o, across, across ? u.x + u.w / 2 : u.y + u.h / 2);
}
/** Mirrors one object about the line x = axis (across) or y = axis. */
export function mirrorObj(o, across, axis) {
  const r2 = (v) => Math.round(v * 100) / 100, k = across ? 0 : 1;
  const flip = (p) => p.map((v, i) => (i % 2 === k ? r2(2 * axis - v) : v));
  const box = (b) => {
    // A box mirrors about its own middle (its own corners, if it has them), then its middle moves.
    const m = [(b.x ?? 0) + b.w / 2, (b.y ?? 0) + b.h / 2];
    if (b.type === "triangle" || b.points) b.points = (b.points ?? [b.x + b.w / 2, b.y, b.x + b.w, b.y + b.h, b.x, b.y + b.h]).map((v, i) => (i % 2 === k ? r2(2 * m[k] - v) : v));
    const d = r2(2 * axis - 2 * m[k]);
    if (across) b.x = r2((b.x ?? 0) + d); else b.y = r2((b.y ?? 0) + d);
    if (b.points) b.points = b.points.map((v, i) => (i % 2 === k ? r2(v + d) : v));
    if (b.rotate) b.rotate = -b.rotate;
  };
  if (o.type === "group") {
    for (const c of o.items ?? []) mirrorObj(c, across, axis);
    for (const m of o.mask ?? []) box(m);
    return;
  }
  if (o.type === "line") o.points = flip(o.points);
  else box(o);
  // Text keeps reading forwards: its alignment swaps, so its words land where the mirror puts them.
  if (o.type === "text" && across && o.align !== "center") { if (o.align === "right") delete o.align; else o.align = "right"; }
  // A fade's direction and a pattern's lines mirror with it (its own inks: a swatch's are the card's).
  const turn = (a) => (((across ? 180 - a : -a) % 360) + 360) % 360;
  if (o.inks && typeof o.inks === "object") for (const v of Object.values(o.inks)) if (v && typeof v === "object" && !v.radial && v.angle != null) v.angle = turn(v.angle);
  if (o.pattern?.angle != null) o.pattern.angle = (180 - o.pattern.angle) % 180;
}

/** The middle of an object's box, card units. */
export const centerOf = (o) => { const b = boxOf(o); return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : null; };

/** Moves objects to `index` in the list at `parent` (a path: [0] for the card, or a group's),
 *  keeping their order: how a layer is dragged in the layers list. Index counts the list as it is
 *  before the move. A group can't go inside itself. Returns their new paths. */
export function moveTo(card, paths, parent, index) {
  const pk = parent.join(".");
  paths = paths.filter((p) => !pk.startsWith(p.join(".") + ".") && pk !== p.join("."));
  if (!paths.length) return [];
  const dest = at(card, parent);
  if (!dest?.items) return paths;
  const objs = paths.map((p) => at(card, p));
  const anchor = dest.items[index] ?? null; // the object they go below (before, in the list)
  remove(card, paths);
  let i = anchor && !objs.includes(anchor) ? dest.items.indexOf(anchor) : Math.min(index, dest.items.length);
  if (i < 0) i = dest.items.length;
  dest.items.splice(i, 0, ...objs);
  return objs.map((o) => pathOf(card, o));
}
/** Where an object is on the card, or null. */
export function pathOf(card, obj) {
  const find = (items, path) => {
    for (let i = 0; i < items.length; i++) {
      if (items[i] === obj) return [...path, i];
      const deeper = items[i].items && find(items[i].items, [...path, i]);
      if (deeper) return deeper;
    }
    return null;
  };
  return find(card.items, []);
}

/** Names a layer; an empty name takes it off. */
export function rename(o, name) {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (n) o.name = n; else delete o.name;
}

/** An object's box on the card, turned as it prints: { x, y, w, h } around it. */
export function boxOf(o) {
  if (!o) return null;
  if (o.type === "group") {
    const boxes = (o.items ?? []).map(boxOf).filter(Boolean);
    return boxes.length ? union(boxes) : null;
  }
  if (o.type === "line") {
    const xs = o.points.filter((_, k) => k % 2 === 0), ys = o.points.filter((_, k) => k % 2 === 1);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  const x = o.x ?? 0, y = o.y ?? 0, w = o.w ?? 0, h = o.h ?? 0, a = (o.rotate ?? 0) * D2R;
  if (!a) return { x, y, w, h };
  const cx = x + w / 2, cy = y + h / 2, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const W = w * c + h * s, H = w * s + h * c;
  return { x: cx - W / 2, y: cy - H / 2, w: W, h: H };
}
export function union(boxes) {
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** The card's own box: its root frame. */
export const cardBox = (card) => ({ x: 0, y: 0, w: card.items[0].w, h: card.items[0].h });

/** Lines objects up: how is left, center, right, top, middle or bottom; with each other, or with
 *  the card (one object always lines up with the card). `measure` gives an object's box (the
 *  editor's measures a text by its letters, not its text box). */
export function align(card, paths, how, withCard, measure = boxOf) {
  const objs = paths.map((p) => at(card, p)).filter(Boolean);
  if (!objs.length) return;
  const ref = withCard || objs.length === 1 ? cardBox(card) : union(objs.map(measure).filter(Boolean));
  for (const o of objs) {
    const b = measure(o);
    if (!b) continue;
    const dx = how === "left" ? ref.x - b.x : how === "center" ? ref.x + ref.w / 2 - (b.x + b.w / 2) : how === "right" ? ref.x + ref.w - (b.x + b.w) : 0;
    const dy = how === "top" ? ref.y - b.y : how === "middle" ? ref.y + ref.h / 2 - (b.y + b.h / 2) : how === "bottom" ? ref.y + ref.h - (b.y + b.h) : 0;
    moveBy(o, dx, dy);
  }
}

/** Spreads objects out evenly, across or down: three or more between the outermost two, the same
 *  space between each; or, withCard, one or more across the whole card, the same space between
 *  each and at the card's edges. */
export function spread(card, paths, across, measure = boxOf, withCard = false) {
  const objs = paths.map((p) => at(card, p)).filter(Boolean);
  const k = across ? "x" : "y", d = across ? "w" : "h";
  const items = objs.map((o) => ({ o, b: measure(o) })).filter((it) => it.b).sort((a, b) => a.b[k] - b.b[k]);
  if (items.length < (withCard ? 1 : 3)) return;
  const first = items[0].b, last = items[items.length - 1].b, total = items.reduce((s, it) => s + it.b[d], 0);
  const span = withCard ? cardBox(card) : { [k]: first[k], [d]: last[k] + last[d] - first[k] };
  const gap = (span[d] - total) / (items.length + (withCard ? 1 : -1));
  let pos = span[k] + (withCard ? gap : 0);
  for (const it of items) {
    const delta = pos - it.b[k];
    moveBy(it.o, across ? delta : 0, across ? 0 : delta);
    pos += it.b[d] + gap;
  }
}

/** Moves objects in their list: "front" and "back" one step, "toFront" and "toBack" all the way. The
 *  last object in a list prints on top. Returns the objects' new paths. */
export function reorder(card, paths, where) {
  const byParent = new Map();
  for (const p of paths) (byParent.get(parentKey(p)) ?? byParent.set(parentKey(p), []).get(parentKey(p))).push(p);
  const out = [];
  for (const group of byParent.values()) {
    const { list } = slot(card, group[0]);
    const chosen = new Set(group.map((p) => list[p[p.length - 1]]));
    let next;
    if (where === "toFront") next = [...list.filter((o) => !chosen.has(o)), ...list.filter((o) => chosen.has(o))];
    else if (where === "toBack") next = [...list.filter((o) => chosen.has(o)), ...list.filter((o) => !chosen.has(o))];
    else {
      next = [...list];
      const step = where === "front" ? 1 : -1;
      const idx = next.map((o, i) => (chosen.has(o) ? i : -1)).filter((i) => i >= 0);
      for (const i of step > 0 ? idx.reverse() : idx) {
        const j = i + step;
        if (j < 0 || j >= next.length || chosen.has(next[j])) continue;
        [next[i], next[j]] = [next[j], next[i]];
      }
    }
    list.splice(0, list.length, ...next);
    const base = group[0].slice(0, -1);
    for (const o of chosen) out.push([...base, list.indexOf(o)]);
  }
  return out;
}

/** Puts objects in one list into a new group, where the topmost of them was. Returns its path. */
export function group(card, paths) {
  if (paths.length < 2 || new Set(paths.map(parentKey)).size > 1) return null;
  const { list } = slot(card, paths[0]);
  const idx = paths.map((p) => p[p.length - 1]).sort((a, b) => a - b);
  const items = idx.map((i) => list[i]);
  const g = { type: "group", items };
  for (const i of [...idx].reverse()) list.splice(i, 1);
  const where = idx[idx.length - 1] - (idx.length - 1);
  list.splice(where, 0, g);
  return [...paths[0].slice(0, -1), where];
}

/** Takes a group's objects out into its list, where it was; its mask shapes come back as shapes on
 *  top. Returns the objects' paths. */
export function ungroup(card, path) {
  const g = at(card, path);
  if (g?.type !== "group") return [path];
  const { list, i } = slot(card, path);
  const back = (g.mask ?? []).map(fromMaskShape);
  const items = [...(g.items ?? []), ...back];
  list.splice(i, 1, ...items);
  return items.map((_, k) => [...path.slice(0, -1), i + k]);
}

/** Makes a box, oval or triangle in a group that group's mask: only what's inside it prints. */
export function makeMask(card, path) {
  const o = at(card, path), { list, i, parent } = slot(card, path);
  if (!o || !MASKABLE.has(o.type) || parent?.type !== "group") return false;
  const m = { type: o.type, x: o.x ?? 0, y: o.y ?? 0, w: o.w, h: o.h };
  if (o.corner) m.corner = o.corner;
  if (o.rotate) m.rotate = o.rotate;
  if (o.points) m.points = o.points;
  list.splice(i, 1);
  (parent.mask ??= []).push(m);
  return true;
}
const fromMaskShape = (m) => ({ ...m, inks: { 0: 1 } });
/** Turns a group's k-th mask shape back into a shape, on top of the group. */
export function unmask(card, groupPath, k) {
  const g = at(card, groupPath);
  if (!g?.mask?.[k]) return false;
  const [m] = g.mask.splice(k, 1);
  if (!g.mask.length) delete g.mask;
  (g.items ??= []).push(fromMaskShape(m));
  return true;
}

/** Removes objects. */
export function remove(card, paths) {
  const sorted = [...paths].sort((a, b) => (samePath(a.slice(0, -1), b.slice(0, -1)) ? b[b.length - 1] - a[a.length - 1] : b.length - a.length));
  for (const p of sorted) { const { list, i } = slot(card, p); list?.splice(i, 1); }
}

/** Adds an object on top of the card. Returns its path. */
export function add(card, o) {
  const list = card.items[0].items;
  list.push(o);
  return [0, list.length - 1];
}

/** Pastes copies of objects onto a card, on top, and returns their paths. `swatches` are the
 *  named colours of the card they came from: any they use that this card lacks come along (under
 *  a new name if this card has a different colour by that name). `offset` moves them (a paste onto
 *  the card they came from lands a little down and right, not on top of the originals). */
export function paste(card, objs, swatches = {}, offset = 0) {
  const names = {}, mine = (card.swatches ??= {});
  const nameFor = (n) => {
    if (n === "paper" || !swatches[n]) return n;
    if (names[n]) return names[n];
    let m = n;
    for (let k = 2; mine[m] && JSON.stringify(mine[m]) !== JSON.stringify(swatches[n]); k++) m = `${n}-${k}`;
    mine[m] ??= structuredClone(swatches[n]);
    return (names[n] = m);
  };
  const walk = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    for (const [k, v] of Object.entries(o)) {
      if (k === "swatch" && typeof v === "string") o[k] = nameFor(v);
      else walk(v);
    }
  };
  return objs.map((o) => {
    const copy = structuredClone(o);
    walk(copy);
    if (offset) moveBy(copy, offset, offset);
    return add(card, copy);
  });
}

/** A new object from a tool (text, rect, ellipse, triangle, line), drawn from (x0, y0) to (x1, y1) in card
 *  units; a click (no drag) makes one of a usual size there. */
export function newObject(tool, x0, y0, x1, y1) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const click = Math.abs(x1 - x0) < 4 && Math.abs(y1 - y0) < 4;
  if (tool === "line") return { type: "line", points: (click ? [x0, y0, x0 + 160, y0] : [x0, y0, x1, y1]).map(r2), weight: 3, inks: { 0: 1 } };
  const [dw, dh] = tool === "text" ? [220, 60] : [120, 120];
  const b = click ? { x: x0, y: y0, w: dw, h: dh } : { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(MIN, Math.abs(x1 - x0)), h: Math.max(MIN, Math.abs(y1 - y0)) };
  for (const k in b) b[k] = r2(b[k]);
  if (tool === "text") return { type: "text", ...b, text: "text", font: "Fraunces", weight: 600, size: 32, inks: { 0: 1 } };
  return { type: tool, ...b, inks: { 0: 1 } };
}
const MIN = 4; // the smallest a box gets, card units

/** Resizes a box, oval, triangle or text from the corner opposite `fixed` to point `to` (card
 *  units), along the object's own turned axes; keepRatio holds its proportions. */
export function resize(o, fixed, to, keepRatio = false) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const a = ((o.rotate ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const vx = to.x - fixed.x, vy = to.y - fixed.y;
  let lx = vx * c + vy * s, ly = -vx * s + vy * c;
  if (keepRatio) {
    const ratio = o.w / o.h || 1, w = Math.max(Math.abs(lx), Math.abs(ly) * ratio);
    lx = Math.sign(lx || 1) * w; ly = Math.sign(ly || 1) * (w / ratio);
  }
  const w = Math.max(MIN, Math.abs(lx)), h = Math.max(MIN, Math.abs(ly));
  const cx = fixed.x + (lx * c - ly * s) / 2, cy = fixed.y + (lx * s + ly * c) / 2;
  Object.assign(o, { x: r2(cx - w / 2), y: r2(cy - h / 2), w: r2(w), h: r2(h) });
}

/** Option-resize on a text: its type follows the box. `from` is the text before the drag and `o`
 *  the same text with its new box. The height sets the type size; what the width adds beyond that
 *  goes into the letters' width (stretch across), and spacing scales with the width. */
export function fitText(o, from) {
  if (o?.type !== "text" || !from?.w || !from?.h) return;
  const r2 = (v) => Math.round(v * 1000) / 1000, kx = o.w / from.w, ky = o.h / from.h;
  const size0 = from.size ?? 16, size = Math.min(400, Math.max(4, Math.round(size0 * ky * 2) / 2));
  const sx0 = from.stretch?.[0] ?? 1, sy = from.stretch?.[1] ?? 1;
  // Evenly: the letters keep their shape (the size's rounding isn't made up in stretch).
  const sx = Math.abs(kx - ky) < 1e-9 ? sx0 : Math.min(4, Math.max(0.1, r2((sx0 * kx * size0) / size)));
  o.size = size;
  if (Math.abs(sx - 1) < 0.005 && sy === 1) delete o.stretch; else o.stretch = [Math.abs(sx - 1) < 0.005 ? 1 : sx, sy];
  if (from.tracking) o.tracking = Math.round(from.tracking * kx * 100) / 100;
  if (from.inset) o.inset = Math.round(from.inset * Math.min(kx, ky) * 100) / 100; // so the lines wrap as before
  if (from.outline?.width) o.outline = { ...from.outline, width: Math.round((from.outline.width * size) / size0 * 100) / 100 };
}

/** Copies objects, a little down and right, on top of the card. Returns their paths. */
export function duplicate(card, paths) {
  return paths.map((p) => at(card, p)).filter(Boolean).map((o) => {
    const copy = structuredClone(o);
    moveBy(copy, 10, 10);
    return add(card, copy);
  });
}

/** The card as the editor prints it: objects hidden while editing become empty groups, so every
 *  path still points at the same place. */
export function viewCard(card, isHidden) {
  const hid = (o) => (isHidden(o) ? { type: "group", items: [] } : o.type === "group" ? { ...o, items: (o.items ?? []).map(hid) } : o);
  return { ...card, items: card.items.map((f) => ({ ...f, items: (f.items ?? []).map(hid) })) };
}

/** Every object's path, top first as the layers list shows them, with its depth. */
export function layers(card) {
  const out = [];
  const walk = (items, path, depth) => {
    for (let i = items.length - 1; i >= 0; i--) {
      const p = [...path, i], o = items[i];
      out.push({ path: p, o, depth });
      if (o.type === "group") walk(o.items ?? [], p, depth + 1);
    }
  };
  walk(card.items[0].items ?? [], [0], 0);
  return out;
}
