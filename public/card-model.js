"use strict";
// Card model (#29): the only code that knows card field names. The maker asks for ink passes,
// patterns, knockouts and text, never for `sw` or `fill.sp`. Cards are in the prototype format
// (the Riso Room's objects, as in cards.json) until riso-strands-artwork lands; then this file and
// the one render function in play.js change, and saved cards are converted once (fromPrototype).
// Loaded as a plain script (window.CardModel); the tests load it in a vm.

(function (root) {
  const FORMAT = "prototype";
  const STORE_KEY = "values-sort-cards-1"; // your versions, apart from your sort (values-sort-1)
  // The limits riso-strands-artwork's untrusted parse will enforce, so cards made now pass it later.
  const LIMITS = { objects: 512, text: 2000 };
  const CARD = 360; // a card's side, in card units

  const clone = (v) => JSON.parse(JSON.stringify(v));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const num = (v, lo, hi, dflt) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
  const r2 = (v) => Math.round(v * 100) / 100;

  // ---- what kind of thing an object is -----------------------------------------------------------

  const SHAPES = ["rect", "ellipse", "tri", "text"];
  const kind = (o) => o.t;
  const isText = (o) => o.t === "text";
  /** Shapes that clip their group and don't print: the maker leaves them alone. */
  const isMask = (o) => !!o.mask;

  // ---- position and size -------------------------------------------------------------------------

  function box(o) { return { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot || 0 }; }
  function setBox(o, b) {
    o.x = r2(b.x); o.y = r2(b.y); o.w = r2(Math.max(4, b.w)); o.h = r2(Math.max(4, b.h));
    const rot = r2(((b.rot % 360) + 540) % 360 - 180);
    if (rot) o.rot = rot; else delete o.rot;
    delete o._bb;
  }

  // ---- ink pass ----------------------------------------------------------------------------------

  /** The swatch an object prints in, or "custom" when it has its own amounts. */
  function inkPass(o) { return o.ink ? "custom" : o.sw || "a"; }
  function setInkPass(o, id) { o.sw = id; delete o.ink; delete o.hold; }

  // ---- pattern (fill) ----------------------------------------------------------------------------

  const GRADIENTS = ["linear", "radial"];
  /** The fill, with its defaults filled in, or null for a plain ink. */
  function pattern(o) {
    const f = o.fill;
    if (!f) return null;
    const cut = !GRADIENTS.includes(f.style);
    return { style: f.style, from: f.from ?? 1, to: f.to ?? 1, angle: f.angle ?? (cut ? 45 : 90), spacing: f.sp ?? 8, weight: f.wt ?? 0.4, at: f.at || "c", cut };
  }
  /** Sets the fill: null removes it; a style change keeps the other settings. */
  function setPattern(o, p) {
    if (!p) { delete o.fill; return; }
    const cur = pattern(o) || { from: 1, to: 1 };
    const next = { ...cur, ...p }, cut = !GRADIENTS.includes(next.style);
    const f = { style: next.style, from: r2(num(next.from, 0, 1, 1)), to: r2(num(next.to, 0, 1, 1)) };
    if (p.angle !== undefined || o.fill?.angle !== undefined) f.angle = Math.round(num(next.angle, -360, 360, cut ? 45 : 90));
    if (cut) {
      if (p.spacing !== undefined || o.fill?.sp !== undefined) f.sp = r2(num(next.spacing, 2, 60, 8));
      if (p.weight !== undefined || o.fill?.wt !== undefined) f.wt = r2(num(next.weight, 0.05, 0.95, 0.4));
      if (p.at !== undefined || o.fill?.at !== undefined) f.at = next.at;
    }
    // Fields the maker doesn't set (from a card someone else drew) stay.
    if (o.fill) for (const k of Object.keys(o.fill)) if (!(k in f) && !["style", "from", "to", "angle", "sp", "wt", "at"].includes(k)) f[k] = o.fill[k];
    o.fill = f;
  }

  // ---- knockout ----------------------------------------------------------------------------------

  /** Knocks out what's under it, with a gap in mm (negative: a ring of bare paper; positive: overlap). */
  function knockout(o) { return { on: !!o.ko, gap: -(o.trap || 0) }; }
  function setKnockout(o, k) {
    if ("on" in k) o.ko = !!k.on;
    if ("gap" in k) { const t = -r2(num(k.gap, -3, 3, 0)); if (t) o.trap = t; else delete o.trap; }
  }

  // ---- text --------------------------------------------------------------------------------------

  function text(o) {
    return { text: o.text || "", font: o.font || "Space Grotesk", weight: o.weight ?? (o.bold ? 700 : 500), italic: !!o.italic, size: o.size, align: o.align || "left", caps: !!o.caps, tracking: o.tracking || 0, leading: o.leading || 1.25 };
  }
  function setText(o, p) {
    if ("text" in p) o.text = String(p.text).slice(0, LIMITS.text);
    if ("font" in p) o.font = String(p.font);
    if ("weight" in p) { o.weight = Math.round(num(p.weight, 100, 900, 500)); delete o.bold; }
    if ("italic" in p) { if (p.italic) o.italic = true; else delete o.italic; }
    if ("size" in p) o.size = r2(num(p.size, 4, 600, 40));
    if ("align" in p) { if (p.align === "left") delete o.align; else o.align = p.align; }
    if ("caps" in p) { if (p.caps) o.caps = true; else delete o.caps; }
    if ("tracking" in p) { const v = r2(num(p.tracking, -20, 60, 0)); if (v) o.tracking = v; else delete o.tracking; }
    if ("leading" in p) { const v = r2(num(p.leading, 0.6, 3, 1.25)); if (v !== 1.25) o.leading = v; else delete o.leading; }
  }

  // ---- making and changing a card ----------------------------------------------------------------

  /** A new shape in pass 1, solid. */
  function newShape(k, b) {
    const o = { t: k, x: 0, y: 0, w: 1, h: 1, sw: "a", ko: false };
    if (k === "text") Object.assign(o, { text: "text", size: 48, font: "Zorzal", weight: 700 });
    setBox(o, b);
    return o;
  }
  const canAdd = (card) => card.objects.length < LIMITS.objects;
  function add(card, o) { if (!canAdd(card)) return -1; card.objects.push(o); return card.objects.length - 1; }
  function remove(card, i) { card.objects.splice(i, 1); }
  /** Moves an object up (+1) or down (−1) the drawing order; returns its new place. */
  function restack(card, i, d) {
    const j = Math.max(0, Math.min(card.objects.length - 1, i + d));
    if (j !== i) { const [o] = card.objects.splice(i, 1); card.objects.splice(j, 0, o); }
    return j;
  }

  // ---- your versions, kept in this browser -------------------------------------------------------

  /** A stored card is used only if it looks like one: a frame and a list of objects with boxes. */
  function okCard(c) {
    return !!c && typeof c === "object" && Array.isArray(c.objects) && c.objects.length <= LIMITS.objects &&
      c.objects.every((o) => o && typeof o === "object" && SHAPES.concat(["line", "pen"]).includes(o.t) && ["x", "y", "w", "h"].every((k) => Number.isFinite(o[k])));
  }
  /** Reads the stored versions: { "<deck number>": card }. Anything unreadable is left out. */
  function readVersions(raw) {
    let st = null;
    try { st = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return {}; }
    if (!st || st.format !== FORMAT || !st.cards || typeof st.cards !== "object") return {};
    const out = {};
    for (const [n, c] of Object.entries(st.cards)) if (okCard(c)) out[n] = c;
    return out;
  }
  const writeVersions = (cards) => JSON.stringify({ format: FORMAT, cards });

  root.CardModel = {
    FORMAT, STORE_KEY, LIMITS, CARD, SHAPES,
    clone, same, kind, isText, isMask,
    box, setBox, inkPass, setInkPass, pattern, setPattern, knockout, setKnockout, text, setText,
    newShape, canAdd, add, remove, restack, okCard, readVersions, writeVersions,
  };
})(typeof window !== "undefined" ? window : globalThis);
