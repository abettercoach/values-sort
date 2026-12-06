"use strict";
var __risoArtwork = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.js
  var index_exports = {};
  __export(index_exports, {
    Art: () => Art,
    DEFAULTS: () => DEFAULTS,
    LIMITS: () => LIMITS,
    PATTERNS: () => PATTERNS,
    Placed: () => Placed,
    SCHEMA: () => SCHEMA,
    VERSION: () => VERSION,
    artwork: () => artwork,
    fromPrototype: () => fromPrototype,
    parse: () => parse
  });

  // src/hit.js
  var D2R = Math.PI / 180;
  var INCHES = { px: 1 / 96, mm: 1 / 25.4, in: 1 };
  function placementFrame(pl, pressUnits) {
    const art = pl.artwork;
    const s = INCHES[
      /** @type {keyof typeof INCHES} */
      art.units ?? "px"
    ] / INCHES[
      /** @type {keyof typeof INCHES} */
      pl.pinned ? "px" : pressUnits
    ] * pl.scale;
    const root = art.items.length === 1 && art.items[0].type === "frame" ? art.items[0] : null;
    const cx = root ? (root.x ?? 0) + root.w / 2 : 0;
    const cy = root ? (root.y ?? 0) + root.h / 2 : 0;
    const a = (pl.rotate ?? 0) * D2R;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    return {
      /** Artwork units → placement coordinates. @param {number} x @param {number} y @returns {[number, number]} */
      out(x, y) {
        const dx = (x - cx) * s;
        const dy = (y - cy) * s;
        return [pl.x + cx * s + c * dx - sn * dy, pl.y + cy * s + sn * dx + c * dy];
      },
      /** Placement coordinates → artwork units. @param {number} x @param {number} y @returns {[number, number]} */
      in(x, y) {
        const dx = x - pl.x - cx * s;
        const dy = y - pl.y - cy * s;
        return [cx + (c * dx + sn * dy) / s, cy + (-sn * dx + c * dy) / s];
      },
      scale: s,
      root
    };
  }
  function local(q, o) {
    const a = -(o.rotate ?? 0) * D2R;
    const cx = (o.x ?? 0) + o.w / 2;
    const cy = (o.y ?? 0) + o.h / 2;
    const dx = q[0] - cx;
    const dy = q[1] - cy;
    return [cx + Math.cos(a) * dx - Math.sin(a) * dy, cy + Math.sin(a) * dx + Math.cos(a) * dy];
  }
  function boxD(x, y, hw, hh, r) {
    const rr = Math.min(r, hw, hh);
    const qx = Math.abs(x) - hw + rr;
    const qy = Math.abs(y) - hh + rr;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
  }
  function inTriangle(q, t) {
    const s = (i, j) => (t[2 * j] - t[2 * i]) * (q[1] - t[2 * i + 1]) - (t[2 * j + 1] - t[2 * i + 1]) * (q[0] - t[2 * i]);
    const a = s(0, 1);
    const b = s(1, 2);
    const c = s(2, 0);
    return a >= 0 && b >= 0 && c >= 0 || a <= 0 && b <= 0 && c <= 0;
  }
  function inside(o, q, lines) {
    if (o.type === "line") {
      const r = (o.weight ?? 1) / 2;
      const p2 = o.points;
      for (let i = 2; i < p2.length; i += 2) {
        const ax = p2[i - 2];
        const ay = p2[i - 1];
        const bx = p2[i] - ax;
        const by = p2[i + 1] - ay;
        const h = Math.max(
          0,
          Math.min(1, ((q[0] - ax) * bx + (q[1] - ay) * by) / Math.max(bx * bx + by * by, 1e-12))
        );
        if (Math.hypot(q[0] - ax - bx * h, q[1] - ay - by * h) <= r) return true;
      }
      return false;
    }
    const [x, y] = local(q, o);
    const cx = o.x + o.w / 2;
    const cy = o.y + o.h / 2;
    const st2 = o.stroke ?? 0;
    if (o.type === "rect" || o.type === "frame") {
      const d = boxD(x - cx, y - cy, o.w / 2, o.h / 2, o.corner ?? 0);
      return st2 ? d <= 0 && d >= -st2 : d <= 0;
    }
    if (o.type === "ellipse") {
      const v = ((x - cx) / (o.w / 2)) ** 2 + ((y - cy) / (o.h / 2)) ** 2;
      if (!st2) return v <= 1;
      const iw = Math.max(o.w / 2 - st2, 1e-9);
      const ih = Math.max(o.h / 2 - st2, 1e-9);
      return v <= 1 && ((x - cx) / iw) ** 2 + ((y - cy) / ih) ** 2 >= 1;
    }
    if (o.type === "triangle") {
      return inTriangle([x, y], o.points ?? [o.x + o.w / 2, o.y, o.x + o.w, o.y + o.h, o.x, o.y + o.h]);
    }
    if (o.type === "text") {
      if (!(x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h)) return false;
      if (!lines) return true;
      const size2 = o.size ?? 16;
      return lines(o).some(
        (l) => x >= o.x + l.x && x <= o.x + l.x + l.width && y >= o.y + l.y - size2 * 0.85 && y <= o.y + l.y + size2 * 0.25
      );
    }
    return false;
  }
  function hitTest(pl, x, y, pressUnits, options = {}) {
    const f = placementFrame(pl, pressUnits);
    let found = null;
    const walk = (items, q, path, groups, shown) => {
      items.forEach((o, i) => {
        const here = [...path, i];
        if (o.type === "group") {
          const masked = !o.mask?.length || o.mask.some((m) => inside(m, q));
          walk(o.items ?? [], q, here, [...groups, o], shown && masked);
        } else if (o.type === "frame") {
          const isRoot = path.length === 0 && o === f.root;
          const clipped = (o.clip ?? true) && !(isRoot && pl.frame === false);
          const inFrame = inside({ ...o, x: o.x ?? 0, y: o.y ?? 0, type: "rect" }, q);
          const [lx, ly] = local(q, { ...o, x: o.x ?? 0, y: o.y ?? 0 });
          walk(o.items ?? [], [lx - (o.x ?? 0), ly - (o.y ?? 0)], here, groups, shown && (!clipped || inFrame));
        } else if (shown && (options.locked || !o.locked) && inside(o, q, options.byLines)) {
          found = { object: o, path: here, groups };
        }
      });
    };
    walk(pl.artwork.items, f.in(x, y), [], [], true);
    return found;
  }
  function boundsOf(pl, path, pressUnits) {
    const f = placementFrame(pl, pressUnits);
    const chain = [];
    let items = pl.artwork.items;
    let o = null;
    for (const i of path) {
      o = items[i];
      if (!o) return null;
      if (o.type === "frame" && i !== path[path.length - 1]) {
        const fr = o;
        const a2 = (fr.rotate ?? 0) * D2R;
        const cx2 = fr.w / 2;
        const cy2 = fr.h / 2;
        chain.push((x, y) => {
          const dx = x - cx2;
          const dy = y - cy2;
          return [
            (fr.x ?? 0) + cx2 + Math.cos(a2) * dx - Math.sin(a2) * dy,
            (fr.y ?? 0) + cy2 + Math.sin(a2) * dx + Math.cos(a2) * dy
          ];
        });
      }
      items = o.items ?? [];
    }
    if (!o) return null;
    let box;
    if (o.type === "line") {
      const xs = o.points.filter((_v, k) => k % 2 === 0);
      const ys = o.points.filter((_v, k) => k % 2 === 1);
      box = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys)
      };
    } else box = { x: o.x ?? 0, y: o.y ?? 0, w: o.w ?? 0, h: o.h ?? 0 };
    const a = o.type === "line" ? 0 : (o.rotate ?? 0) * D2R;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const corners = [
      [box.x, box.y],
      [box.x + box.w, box.y],
      [box.x + box.w, box.y + box.h],
      [box.x, box.y + box.h]
    ].map(([x, y]) => {
      let q = [
        cx + Math.cos(a) * (x - cx) - Math.sin(a) * (y - cy),
        cy + Math.sin(a) * (x - cx) + Math.cos(a) * (y - cy)
      ];
      for (let k = chain.length - 1; k >= 0; k--) q = chain[k](q[0], q[1]);
      return f.out(q[0], q[1]);
    });
    return { box, corners };
  }

  // src/pack.js
  function pack(v, out, o) {
    const a = Math.abs(v);
    if (!(a >= 2 ** -31) || !Number.isFinite(v)) {
      out[o] = out[o + 1] = out[o + 2] = 0;
      return;
    }
    let e = Math.floor(Math.log2(a));
    let m = Math.round((a / 2 ** e - 1) * 131072);
    if (m >= 131072) {
      m = 0;
      e++;
    } else if (m < 0) {
      m += 131072;
      e--;
    }
    const E = Math.min(63, e + 32);
    if (E !== e + 32) m = 131071;
    out[o] = (v < 0 ? 128 : 0) + E * 2 + (m >> 16);
    out[o + 1] = m >> 8 & 255;
    out[o + 2] = m & 255;
  }

  // src/schema.js
  var SCHEMA = "riso-artwork";
  var VERSION = 1;
  var SHAPES = (
    /** @type {const} */
    ["rect", "ellipse", "triangle", "line"]
  );
  var TYPES = (
    /** @type {const} */
    [...SHAPES, "text", "group", "frame"]
  );
  var MODES = (
    /** @type {const} */
    ["cover", "add", "invert"]
  );
  var PATTERNS = (
    /** @type {const} */
    [
      "lines",
      "crosshatch",
      "contour",
      "stipple",
      "woodgrain",
      "weave",
      "topographic",
      "fingerprint",
      "brick",
      "rings",
      "rays",
      "ripple",
      "spiral",
      "waves"
    ]
  );
  var LIMITS = {
    objects: 512,
    masks: 64,
    depth: 8,
    textPerObject: 2e3,
    text: 1e4,
    /** Positions and sizes within ± this many root-frame sizes (or `extent` units without a frame). */
    span: 16,
    extent: 1e5
  };
  var DEFAULTS = {
    mode: "cover",
    knockout: false,
    overlap: 0,
    rotate: 0,
    corner: 0,
    size: 16,
    weight: 400,
    align: "left",
    verticalAlign: "top",
    tracking: 0,
    leading: 1.25,
    stretch: [1, 1],
    inset: 0,
    wrap: true,
    pattern: { angle: 45, spacing: 8, weight: 0.4, origin: [0.5, 0.5], strands: 1, gaps: 0 },
    clip: true
  };
  var KNOWN = {
    artwork: ["schema", "version", "units", "name", "swatches", "items"],
    common: [
      "type",
      "swatch",
      "inks",
      "mode",
      "knockout",
      "overlap",
      "holdback",
      "pattern",
      "rotate",
      "name",
      "locked"
    ],
    rect: ["x", "y", "w", "h", "corner", "stroke"],
    ellipse: ["x", "y", "w", "h", "stroke"],
    triangle: ["x", "y", "w", "h", "stroke", "points"],
    line: ["points", "weight", "arrow"],
    text: [
      "x",
      "y",
      "w",
      "h",
      "text",
      "font",
      "weight",
      "italic",
      "size",
      "align",
      "verticalAlign",
      "caps",
      "tracking",
      "leading",
      "stretch",
      "inset",
      "wrap",
      "outline"
    ],
    group: ["type", "name", "mask", "items", "rotate", "locked"],
    frame: ["type", "name", "x", "y", "w", "h", "corner", "border", "clip", "items", "rotate", "locked"],
    mask: ["type", "x", "y", "w", "h", "corner", "rotate", "points"]
  };
  function parse(input, options = {}) {
    const untrusted = !!options.untrusted;
    const limits = { ...LIMITS, ...options.limits };
    const errors = [];
    const warnings = [];
    let data = input;
    if (typeof input === "string") {
      try {
        data = JSON.parse(input);
      } catch (e) {
        return { artwork: null, errors: [{ path: "", message: `not JSON: ${String(e)}` }], warnings };
      }
    }
    if (!isObject(data))
      return { artwork: null, errors: [{ path: "", message: "artwork must be an object" }], warnings };
    const src = (
      /** @type {Record<string, any>} */
      data
    );
    if (src.schema !== SCHEMA) errors.push({ path: "schema", message: `must be "${SCHEMA}"` });
    const version = src.version ?? VERSION;
    if (!Number.isInteger(version) || version < 1)
      errors.push({ path: "version", message: "must be a whole number" });
    else if (version > VERSION) {
      errors.push({
        path: "version",
        message: `version ${version} is newer than this package reads (${VERSION})`
      });
    }
    if (errors.length) return { artwork: null, errors, warnings };
    const ctx = {
      untrusted,
      limits,
      errors,
      warnings,
      objects: 0,
      textTotal: 0,
      /** @type {Set<string>} */
      swatchIds: /* @__PURE__ */ new Set(["paper"]),
      span: limits.extent
    };
    const out = untrusted ? {} : { ...src };
    out.schema = SCHEMA;
    out.version = VERSION;
    const units = src.units ?? "px";
    if (!["px", "mm", "in"].includes(units)) err(ctx, "units", 'must be "px", "mm" or "in"');
    out.units = units;
    if (src.name !== void 0) out.name = str(ctx, "name", src.name, 200);
    if (src.swatches !== void 0) {
      if (!isObject(src.swatches)) err(ctx, "swatches", "must be an object of swatch ids");
      else {
        const sw = {};
        for (const [id, s] of Object.entries(src.swatches)) {
          if (Object.keys(sw).length >= 64) {
            err(ctx, "swatches", "at most 64 swatches");
            break;
          }
          if (!isObject(s)) {
            err(ctx, `swatches.${id}`, "must be an object with inks");
            continue;
          }
          const keep = untrusted ? {} : { ...s };
          keep.inks = inks(ctx, `swatches.${id}.inks`, s.inks ?? {});
          sw[id] = keep;
          ctx.swatchIds.add(id);
        }
        out.swatches = sw;
      }
    }
    if (!Array.isArray(src.items)) err(ctx, "items", "must be a list of objects");
    else {
      const root = src.items.length === 1 && src.items[0]?.type === "frame" ? src.items[0] : null;
      if (root && Number.isFinite(root.w) && Number.isFinite(root.h)) {
        ctx.span = Math.min(limits.extent, limits.span * Math.max(Math.abs(root.w), Math.abs(root.h), 1));
      }
      out.items = list(ctx, "items", src.items, 1);
    }
    if (!errors.length) PARSED.add(out);
    return { artwork: errors.length ? null : out, errors, warnings };
  }
  var PARSED = /* @__PURE__ */ new WeakSet();
  function list(ctx, path, items, depth) {
    if (depth > ctx.limits.depth) {
      err(ctx, path, `nested deeper than ${ctx.limits.depth}`);
      return [];
    }
    const out = [];
    for (let i = 0; i < items.length; i++) {
      const o = object(ctx, `${path}[${i}]`, items[i], depth);
      if (o) out.push(o);
    }
    return out;
  }
  function object(ctx, path, o, depth) {
    if (!isObject(o)) return err(ctx, path, "must be an object");
    if (!TYPES.includes(o.type)) {
      if (ctx.untrusted) {
        warn(ctx, path, `unknown type "${o.type}" dropped`);
        return null;
      }
      return { ...o };
    }
    if (++ctx.objects > ctx.limits.objects) {
      if (ctx.objects === ctx.limits.objects + 1) err(ctx, path, `more than ${ctx.limits.objects} objects`);
      return null;
    }
    const t = o.type;
    const out = ctx.untrusted ? { type: t } : { ...o };
    const K = (
      /** @type {Record<string, string[]>} */
      KNOWN
    );
    const known = t === "group" || t === "frame" ? K[t] : [...K.common, ...K[t]];
    if (ctx.untrusted) {
      for (const k of Object.keys(o))
        if (!known.includes(k)) warn(ctx, `${path}.${k}`, "unknown field dropped");
    }
    const P = (k) => `${path}.${k}`;
    if (o.name !== void 0) out.name = str(ctx, P("name"), o.name, 200);
    if (o.locked !== void 0) out.locked = bool(ctx, P("locked"), o.locked);
    if (o.rotate !== void 0) out.rotate = num(ctx, P("rotate"), o.rotate);
    if (t === "group") {
      if (o.mask !== void 0) {
        if (!Array.isArray(o.mask)) err(ctx, P("mask"), "must be a list of shapes");
        else {
          if (o.mask.length > ctx.limits.masks) err(ctx, P("mask"), `at most ${ctx.limits.masks} mask shapes`);
          out.mask = o.mask.slice(0, ctx.limits.masks).map((m, i) => mask(ctx, `${P("mask")}[${i}]`, m));
        }
      }
      out.items = Array.isArray(o.items) ? list(ctx, P("items"), o.items, depth + 1) : err(ctx, P("items"), "must be a list") || [];
      return out;
    }
    if (t === "frame") {
      for (const k of ["x", "y"]) if (o[k] !== void 0) out[k] = coord(ctx, P(k), o[k]);
      out.w = size(ctx, P("w"), o.w);
      out.h = size(ctx, P("h"), o.h);
      if (o.corner !== void 0) out.corner = nonneg(ctx, P("corner"), o.corner);
      if (o.clip !== void 0) out.clip = bool(ctx, P("clip"), o.clip);
      if (o.border !== void 0) {
        if (!isObject(o.border)) err(ctx, P("border"), "must be { width, swatch }");
        else {
          const b = ctx.untrusted ? {} : { ...o.border };
          b.width = nonneg(ctx, `${P("border")}.width`, o.border.width);
          if (o.border.swatch !== void 0)
            b.swatch = swatchRef(ctx, `${P("border")}.swatch`, o.border.swatch);
          out.border = b;
        }
      }
      out.items = Array.isArray(o.items) ? list(ctx, P("items"), o.items, depth + 1) : err(ctx, P("items"), "must be a list") || [];
      return out;
    }
    if (o.swatch !== void 0) out.swatch = swatchRef(ctx, P("swatch"), o.swatch);
    if (o.inks !== void 0) out.inks = inks(ctx, P("inks"), o.inks);
    if (o.mode !== void 0) out.mode = oneOf(ctx, P("mode"), o.mode, MODES);
    if (o.knockout !== void 0) out.knockout = bool(ctx, P("knockout"), o.knockout);
    if (o.overlap !== void 0) out.overlap = coord(ctx, P("overlap"), o.overlap);
    if (o.holdback !== void 0) out.holdback = nonneg(ctx, P("holdback"), o.holdback);
    if (o.pattern !== void 0) out.pattern = pattern(ctx, P("pattern"), o.pattern);
    if (t === "line") {
      out.points = points(ctx, P("points"), o.points, 4);
      if (o.weight !== void 0) out.weight = nonneg(ctx, P("weight"), o.weight);
      if (o.arrow !== void 0) out.arrow = oneOf(ctx, P("arrow"), o.arrow, ["start", "end", "both"]);
      return out;
    }
    for (const k of ["x", "y"]) out[k] = coord(ctx, P(k), o[k]);
    for (const k of ["w", "h"]) out[k] = size(ctx, P(k), o[k]);
    if (o.stroke !== void 0) out.stroke = nonneg(ctx, P("stroke"), o.stroke);
    if (t === "rect" && o.corner !== void 0) out.corner = nonneg(ctx, P("corner"), o.corner);
    if (t === "triangle" && o.points !== void 0) out.points = points(ctx, P("points"), o.points, 6, 6);
    if (t === "text") text(ctx, path, o, out);
    return out;
  }
  function text(ctx, path, o, out) {
    const P = (k) => `${path}.${k}`;
    const s = typeof o.text === "string" ? o.text : err(ctx, P("text"), "must be a string") || "";
    if (s.length > ctx.limits.textPerObject)
      err(ctx, P("text"), `longer than ${ctx.limits.textPerObject} characters`);
    ctx.textTotal += s.length;
    if (ctx.textTotal > ctx.limits.text && ctx.textTotal - s.length <= ctx.limits.text) {
      err(ctx, P("text"), `more than ${ctx.limits.text} characters of text in all`);
    }
    out.text = s;
    if (o.font !== void 0) out.font = str(ctx, P("font"), o.font, 100);
    if (o.weight !== void 0) {
      const w = num(ctx, P("weight"), o.weight);
      out.weight = ctx.untrusted ? clampTo(ctx, P("weight"), w, 1, 1e3) : w;
    }
    for (const k of ["italic", "caps", "wrap"]) if (o[k] !== void 0) out[k] = bool(ctx, P(k), o[k]);
    if (o.size !== void 0) out.size = size(ctx, P("size"), o.size);
    if (o.align !== void 0) out.align = oneOf(ctx, P("align"), o.align, ["left", "center", "right"]);
    if (o.verticalAlign !== void 0)
      out.verticalAlign = oneOf(ctx, P("verticalAlign"), o.verticalAlign, ["top", "middle"]);
    if (o.tracking !== void 0) out.tracking = coord(ctx, P("tracking"), o.tracking);
    if (o.leading !== void 0)
      out.leading = clampTo(ctx, P("leading"), num(ctx, P("leading"), o.leading), 0.1, 10);
    if (o.inset !== void 0) out.inset = nonneg(ctx, P("inset"), o.inset);
    if (o.stretch !== void 0) {
      if (!Array.isArray(o.stretch) || o.stretch.length !== 2) err(ctx, P("stretch"), "must be [x, y]");
      else
        out.stretch = o.stretch.map(
          (v, i) => clampTo(ctx, `${P("stretch")}[${i}]`, num(ctx, `${P("stretch")}[${i}]`, v), 0.01, 100)
        );
    }
    if (o.outline !== void 0) {
      if (!isObject(o.outline)) err(ctx, P("outline"), "must be { width, swatch, only }");
      else {
        const ol = ctx.untrusted ? {} : { ...o.outline };
        ol.width = nonneg(ctx, `${P("outline")}.width`, o.outline.width);
        if (o.outline.swatch !== void 0)
          ol.swatch = swatchRef(ctx, `${P("outline")}.swatch`, o.outline.swatch);
        if (o.outline.only !== void 0) ol.only = bool(ctx, `${P("outline")}.only`, o.outline.only);
        out.outline = ol;
      }
    }
  }
  function mask(ctx, path, m) {
    if (!isObject(m) || !["rect", "ellipse", "triangle"].includes(m.type)) {
      return err(ctx, path, "a mask shape is a rect, ellipse or triangle");
    }
    const out = ctx.untrusted ? { type: m.type } : { ...m };
    for (const k of ["x", "y"]) out[k] = coord(ctx, `${path}.${k}`, m[k]);
    for (const k of ["w", "h"]) out[k] = size(ctx, `${path}.${k}`, m[k]);
    if (m.corner !== void 0) out.corner = nonneg(ctx, `${path}.corner`, m.corner);
    if (m.rotate !== void 0) out.rotate = num(ctx, `${path}.rotate`, m.rotate);
    if (m.type === "triangle" && m.points !== void 0)
      out.points = points(ctx, `${path}.points`, m.points, 6, 6);
    return out;
  }
  function pattern(ctx, path, p2) {
    if (!isObject(p2)) return err(ctx, path, "must be { kind, ... }");
    const out = ctx.untrusted ? {} : { ...p2 };
    out.kind = oneOf(ctx, `${path}.kind`, p2.kind, PATTERNS);
    if (p2.angle !== void 0) out.angle = num(ctx, `${path}.angle`, p2.angle);
    if (p2.spacing !== void 0)
      out.spacing = clampTo(ctx, `${path}.spacing`, num(ctx, `${path}.spacing`, p2.spacing), 0.01, ctx.span);
    if (p2.weight !== void 0)
      out.weight = clampTo(ctx, `${path}.weight`, num(ctx, `${path}.weight`, p2.weight), 0, 1);
    for (const k of ["strands", "gaps"]) if (p2[k] !== void 0) out[k] = amount(ctx, `${path}.${k}`, p2[k]);
    if (p2.origin !== void 0) {
      if (!Array.isArray(p2.origin) || p2.origin.length !== 2)
        err(ctx, `${path}.origin`, "must be [x, y] (0\u20131 of the box)");
      else
        out.origin = p2.origin.map(
          (v, i) => clampTo(ctx, `${path}.origin[${i}]`, num(ctx, `${path}.origin[${i}]`, v), -1, 2)
        );
    }
    return out;
  }
  function inks(ctx, path, v) {
    if (!isObject(v)) return err(ctx, path, "must be an object of ink amounts");
    const out = {};
    for (const [k, a] of Object.entries(v)) {
      if (!/^(\d|[A-Za-z][A-Za-z0-9]{0,40})$/.test(k)) {
        err(ctx, `${path}.${k}`, "an ink is a drum index (0\u20135) or an ink name");
        continue;
      }
      if (isObject(a)) {
        const g = { from: amount(ctx, `${path}.${k}.from`, a.from), to: amount(ctx, `${path}.${k}.to`, a.to) };
        if (a.radial !== void 0) g.radial = bool(ctx, `${path}.${k}.radial`, a.radial);
        if (a.angle !== void 0) g.angle = num(ctx, `${path}.${k}.angle`, a.angle);
        out[k] = g;
      } else out[k] = amount(ctx, `${path}.${k}`, a);
    }
    return out;
  }
  function swatchRef(ctx, path, v) {
    if (typeof v !== "string") return err(ctx, path, "must be a swatch id");
    if (!ctx.swatchIds.has(v)) err(ctx, path, `no swatch "${v}" in the artwork's swatches`);
    return v;
  }
  function points(ctx, path, v, min, max = Infinity) {
    if (!Array.isArray(v) || v.length < min || v.length > max || v.length % 2) {
      return err(
        ctx,
        path,
        max === min ? `must be ${min} numbers` : `must be an even list of at least ${min} numbers`
      ) || [];
    }
    if (v.length > 2 * 4096) return err(ctx, path, "at most 4096 points") || [];
    return v.map((p2, i) => coord(ctx, `${path}[${i}]`, p2));
  }
  var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  function err(ctx, path, message) {
    ctx.errors.push({ path, message });
    return null;
  }
  function warn(ctx, path, message) {
    ctx.warnings.push({ path, message });
  }
  function num(ctx, path, v) {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      err(ctx, path, "must be a finite number");
      return 0;
    }
    return v;
  }
  function clampTo(ctx, path, v, lo, hi) {
    if (v >= lo && v <= hi) return v;
    if (!ctx.untrusted) return v;
    warn(ctx, path, `clamped to ${lo}\u2013${hi}`);
    return Math.min(hi, Math.max(lo, v));
  }
  var coord = (ctx, path, v) => clampTo(ctx, path, num(ctx, path, v), -ctx.span, ctx.span);
  var size = (ctx, path, v) => clampTo(ctx, path, num(ctx, path, v), 0, ctx.span);
  var nonneg = (ctx, path, v) => clampTo(ctx, path, num(ctx, path, v), 0, ctx.span);
  function amount(ctx, path, v) {
    const a = num(ctx, path, v);
    if (a >= 0 && a <= 1) return a;
    warn(ctx, path, "clamped to 0\u20131");
    return Math.min(1, Math.max(0, a));
  }
  function bool(ctx, path, v) {
    if (typeof v !== "boolean") err(ctx, path, "must be true or false");
    return !!v;
  }
  function str(ctx, path, v, max) {
    if (typeof v !== "string") return err(ctx, path, "must be a string") ?? "";
    if (v.length > max) err(ctx, path, `longer than ${max} characters`);
    return v;
  }
  function oneOf(ctx, path, v, options) {
    if (!options.includes(v)) err(ctx, path, `must be one of ${options.join(", ")}`);
    return v;
  }

  // src/scene.js
  var TEXELS = 12;
  var STRIDE = TEXELS * 3;
  var MASK_TEXELS = 5;
  var MASK_FLOATS = MASK_TEXELS * 3;
  var KIND = { rect: 0, ellipse: 1, segment: 2, triangle: 3, glyph: 4, rectLine: 5, ellipseLine: 6 };
  var FILL = { solid: 0, linear: 1, radial: 2 };
  var D2R2 = Math.PI / 180;
  var NO_CLIP = 1e9;
  var INCHES2 = { px: 1 / 96, mm: 1 / 25.4, in: 1 };
  function xf(s, angle, tx, ty) {
    return { s, angle, cos: Math.cos(angle), sin: Math.sin(angle), tx, ty };
  }
  function apply(t, x, y) {
    const X = x * t.s;
    const Y = y * t.s;
    return [t.tx + t.cos * X - t.sin * Y, t.ty + t.sin * X + t.cos * Y];
  }
  function child(t, x, y, a, cx, cy) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ox = x + cx - (ca * cx - sa * cy);
    const oy = y + cy - (sa * cx + ca * cy);
    const [tx, ty] = apply(t, ox, oy);
    return xf(t.s, t.angle + a, tx, ty);
  }
  function buildScene(placements, ctx) {
    let data = new Float32Array(STRIDE * 256);
    let n = 0;
    const items = [];
    let style = solidStyle([0, 0, 0, 0], 0);
    let clip = [0, 0, NO_CLIP, NO_CLIP, 0, 0];
    let mask2 = [0, 0];
    const masks = [];
    let pinned = false;
    let toCanvas = (x, y) => [x, y];
    function push(...v) {
      if ((n + 1) * STRIDE > data.length) {
        const d = new Float32Array(data.length * 2);
        d.set(data);
        data = d;
      }
      const o = n * STRIDE;
      for (let i = 0; i < 12; i++) data[o + i] = v[i] ?? 0;
      data.set(style.v, o + 12);
      data.set(clip, o + 27);
      data[o + 33] = mask2[0];
      data[o + 34] = mask2[1];
      n++;
    }
    function item(ink, b, fn) {
      const start = n;
      fn();
      if (n === start) return;
      const a = style.v[0];
      const c = Math.abs(Math.cos(a));
      const sn = Math.abs(Math.sin(a));
      const hw = (b[2] - b[0]) / 2;
      const hh = (b[3] - b[1]) / 2;
      const pad = 2 + Math.abs(ink.overlap) + ink.holdback;
      const rx = c * hw + sn * hh + pad;
      const ry = sn * hw + c * hh + pad;
      const cx = (b[0] + b[2]) / 2;
      const cy = (b[1] + b[3]) / 2;
      const [x0, y0] = toCanvas(cx - rx, cy - ry);
      const [x1, y1] = toCanvas(cx + rx, cy + ry);
      const key = `${ink.amounts.join()}|${ink.mode}|${ink.knockout ? 1 : 0}|${ink.overlap}|${ink.holdback}|${ink.pinned ? 1 : 0}`;
      items.push({ ink: { ...ink, pinned }, key, start, count: n - start, box: [x0, y0, x1, y1] });
    }
    const emit = {
      item,
      push,
      get style() {
        return style;
      },
      set style(s) {
        style = s;
      },
      get clip() {
        return clip;
      },
      set clip(c) {
        clip = c;
      },
      get mask() {
        return mask2;
      },
      set mask(m) {
        mask2 = m;
      }
    };
    function visible(cx, cy, hw, hh, angle) {
      const { W, H, k, view } = ctx;
      const z = pinned ? 1 : view.zoom;
      const vx = pinned ? -W / 2 : -W / 2 + view.x * k;
      const vy = pinned ? -H / 2 : -H / 2 + view.y * k;
      const q = 2 ** Math.ceil(Math.log2(Math.max(W, H) / z / 4));
      const A = !pinned && ctx.area ? ctx.area : [vx, vy, vx + W / z, vy + H / z];
      const ax0 = Math.floor(A[0] / q) * q;
      const ay0 = Math.floor(A[1] / q) * q;
      const ax1 = Math.ceil(A[2] / q) * q;
      const ay1 = Math.ceil(A[3] / q) * q;
      const c = Math.cos(-angle);
      const sn = Math.sin(-angle);
      const P = [
        [ax0, ay0],
        [ax1, ay0],
        [ax0, ay1],
        [ax1, ay1]
      ].map(([x, y]) => [cx + (x - cx) * c - (y - cy) * sn, cy + (x - cx) * sn + (y - cy) * c]);
      const x0 = Math.max(cx - hw, Math.min(...P.map((v) => v[0])));
      const y0 = Math.max(cy - hh, Math.min(...P.map((v) => v[1])));
      const x1 = Math.min(cx + hw, Math.max(...P.map((v) => v[0])));
      const y1 = Math.min(cy + hh, Math.max(...P.map((v) => v[1])));
      if (x1 <= x0 || y1 <= y0) return null;
      return [x0 - (cx - hw), y0 - (cy - hh), x1 - (cx - hw), y1 - (cy - hh)];
    }
    for (const pl of placements) {
      const art = pl.artwork;
      pinned = pl.pinned;
      const { W, H, k, view } = ctx;
      const unitScale = INCHES2[
        /** @type {keyof typeof INCHES} */
        art.units ?? "px"
      ] / INCHES2[
        /** @type {keyof typeof INCHES} */
        pinned ? "px" : ctx.units
      ];
      const s = unitScale * pl.scale * (pinned ? 1 : k);
      const ox = -W / 2 + pl.x * (pinned ? 1 : k);
      const oy = -H / 2 + pl.y * (pinned ? 1 : k);
      toCanvas = pinned ? (x, y) => [x + W / 2, y + H / 2] : (x, y) => [(x + W / 2 - view.x * k) * view.zoom, (y + H / 2 - view.y * k) * view.zoom];
      const root = art.items.length === 1 && art.items[0].type === "frame" ? art.items[0] : null;
      const cx = root ? (root.x ?? 0) + root.w / 2 : 0;
      const cy = root ? (root.y ?? 0) + root.h / 2 : 0;
      const a = (pl.rotate ?? 0) * D2R2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const t = xf(s, a, ox + s * (cx - (ca * cx - sa * cy)), oy + s * (cy - (sa * cx + ca * cy)));
      clip = [0, 0, NO_CLIP, NO_CLIP, 0, 0];
      mask2 = [0, 0];
      const swatches = { paper: { inks: {} }, ...art.swatches };
      walk(art.items, t, { swatches, frame: pl.frame, root: true });
    }
    function walk(list2, t, env) {
      for (const o of list2) {
        if (o.type === "group") {
          const before = mask2;
          if (o.mask?.length) {
            mask2 = [masks.length / MASK_FLOATS, o.mask.length];
            for (const m of o.mask) maskShape(m, t);
          }
          walk(o.items ?? [], t, { ...env, root: false });
          mask2 = before;
        } else if (o.type === "frame") {
          frame(o, t, env);
        } else if (o.type === "text") {
          ctx.text?.(o, t, emit, {
            inkOf: (obj) => inkOf(obj, env.swatches, t),
            swatchInk: (id) => inkOf({ ...o, inks: void 0, swatch: id }, env.swatches, t),
            devicePx: ctx.devicePx ? ctx.devicePx(pinned) : (pinned ? 1 : ctx.view.zoom) * ctx.drumDensity,
            visible,
            // A part's fill (pattern or gradient) across the text box, as for shapes.
            styleOf: (part, box, angle) => styleFor(o, part, box, angle, t.s)
          });
        } else if (o.type in { rect: 1, ellipse: 1, triangle: 1, line: 1 }) {
          shape(o, t, env);
        }
      }
    }
    function frame(o, t, env) {
      const fx = o.x ?? 0;
      const fy = o.y ?? 0;
      const a = (o.rotate ?? 0) * D2R2;
      const inner = child(t, fx, fy, a, o.w / 2, o.h / 2);
      const show = !(env.root && env.frame === false);
      const before = clip;
      if (show && (o.clip ?? DEFAULTS.clip)) {
        const [ccx, ccy] = apply(inner, o.w / 2, o.h / 2);
        clip = [ccx, ccy, o.w / 2 * t.s, o.h / 2 * t.s, inner.angle, (o.corner ?? 0) * t.s];
      }
      walk(o.items ?? [], inner, { ...env, root: false });
      clip = before;
      if (show && o.border && o.border.width > 0) {
        const ink = inkOf({ swatch: o.border.swatch }, env.swatches, t);
        const [ccx, ccy] = apply(inner, o.w / 2, o.h / 2);
        const hw = o.w / 2 * t.s;
        const hh = o.h / 2 * t.s;
        style = solidStyle([ccx, ccy, hw, hh], inner.angle);
        for (const part of ink) {
          item(
            part.ink,
            [ccx - hw, ccy - hh, ccx + hw, ccy + hh],
            () => push(
              KIND.rectLine,
              ccx - hw,
              ccy - hh,
              2 * hw,
              2 * hh,
              o.border.width * t.s,
              (o.corner ?? 0) * t.s,
              1
            )
          );
        }
      }
    }
    function shape(o, t, env) {
      const parts = inkOf(o, env.swatches, t);
      if (o.type === "line") {
        const pts = o.points;
        const P = [];
        for (let i = 0; i < pts.length; i += 2) P.push(apply(t, pts[i], pts[i + 1]));
        const xs = P.map((q) => q[0]);
        const ys = P.map((q) => q[1]);
        const b2 = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const r = (o.weight ?? 1) * t.s / 2;
        for (const part of parts) {
          style = styleFor(o, part, b2, 0, t.s);
          item(part.ink, [b2[0] - r, b2[1] - r, b2[2] + r, b2[3] + r], () => {
            for (let i = 1; i < P.length; i++)
              push(KIND.segment, P[i - 1][0], P[i - 1][1], P[i][0], P[i][1], r, 0, 1);
            if (P.length === 1) push(KIND.segment, P[0][0], P[0][1], P[0][0], P[0][1], r, 0, 1);
            if (o.arrow) {
              const ends = o.arrow === "both" ? [1, 0] : o.arrow === "start" ? [0] : [1];
              for (const e of ends) {
                const [q, prev] = e ? [P[P.length - 1], P[P.length - 2]] : [P[0], P[1]];
                if (!prev) continue;
                const a = Math.atan2(q[1] - prev[1], q[0] - prev[0]);
                const L = r * 8 + 6 * t.s;
                const sp = 0.42;
                push(
                  KIND.triangle,
                  q[0] + Math.cos(a) * r * 1.6,
                  q[1] + Math.sin(a) * r * 1.6,
                  q[0] - Math.cos(a - sp) * L,
                  q[1] - Math.sin(a - sp) * L,
                  q[0] - Math.cos(a + sp) * L,
                  q[1] - Math.sin(a + sp) * L,
                  1
                );
              }
            }
          });
        }
        return;
      }
      const [cx, cy] = apply(t, o.x + o.w / 2, o.y + o.h / 2);
      const hw = o.w / 2 * t.s;
      const hh = o.h / 2 * t.s;
      const angle = t.angle + (o.rotate ?? 0) * D2R2;
      const b = [cx - hw, cy - hh, cx + hw, cy + hh];
      const st2 = o.stroke ? o.stroke * t.s : 0;
      for (const part of parts) {
        style = styleFor(o, part, [cx, cy, hw, hh], angle, t.s);
        item(part.ink, b, () => {
          if (o.type === "rect") {
            if (st2) push(KIND.rectLine, b[0], b[1], 2 * hw, 2 * hh, st2, (o.corner ?? 0) * t.s, 1);
            else push(KIND.rect, b[0], b[1], 2 * hw, 2 * hh, (o.corner ?? 0) * t.s, 0, 1);
          } else if (o.type === "ellipse") {
            if (st2) push(KIND.ellipseLine, b[0], b[1], 2 * hw, 2 * hh, st2, 0, 1);
            else push(KIND.ellipse, b[0], b[1], 2 * hw, 2 * hh, 0, 0, 1);
          } else {
            const local2 = o.points ?? [o.x + o.w / 2, o.y, o.x + o.w, o.y + o.h, o.x, o.y + o.h];
            const q = [];
            for (let i = 0; i < 6; i += 2)
              q.push(cx + (local2[i] - o.x - o.w / 2) * t.s, cy + (local2[i + 1] - o.y - o.h / 2) * t.s);
            if (!st2) push(KIND.triangle, q[0], q[1], q[2], q[3], q[4], q[5], 1);
            else {
              for (const [i, j] of [
                [0, 1],
                [1, 2],
                [2, 0]
              ]) {
                push(KIND.segment, q[2 * i], q[2 * i + 1], q[2 * j], q[2 * j + 1], st2 / 2, 0, 1);
              }
            }
          }
        });
      }
    }
    function inkOf(o, swatches, t) {
      const src = o.inks ?? swatches[o.swatch ?? ""]?.inks ?? {};
      const amounts = new Array(ctx.drums).fill(0);
      const grads = /* @__PURE__ */ new Map();
      for (const [key, v] of Object.entries(src)) {
        const d = /^\d+$/.test(key) ? Number(key) : ctx.drumOf(key);
        if (!(d >= 0 && d < ctx.drums)) continue;
        if (typeof v === "number") amounts[d] = v;
        else {
          const peak = Math.max(v.from, v.to);
          amounts[d] = peak > 0 ? 1 : 0;
          if (peak > 0) grads.set(d, { from: v.from, to: v.to, radial: !!v.radial, angle: v.angle ?? 0 });
        }
      }
      const base = {
        mode: o.mode ?? "cover",
        knockout: !!o.knockout,
        overlap: (o.overlap ?? 0) * t.s,
        holdback: (o.holdback ?? 0) * t.s,
        pinned
      };
      const g = [...grads.values()];
      const same = g.every(
        (x) => x.from === g[0].from && x.to === g[0].to && x.radial === g[0].radial && x.angle === g[0].angle
      );
      const flat = amounts.some((v, i) => v > 0 && !grads.has(i));
      if (g.length === 0 || same && !flat) return [{ ink: { ...base, amounts }, ramp: g[0] ?? null }];
      const parts = [];
      const flatAmounts = amounts.map((v, i) => grads.has(i) ? 0 : v);
      if (flatAmounts.some((v) => v > 0)) parts.push({ ink: { ...base, amounts: flatAmounts }, ramp: null });
      for (const [d, r] of grads) {
        const a = new Array(ctx.drums).fill(0);
        a[d] = amounts[d];
        parts.push({ ink: { ...base, amounts: a, knockout: parts.length === 0 && base.knockout }, ramp: r });
      }
      return parts;
    }
    function styleFor(o, part, b, angle, scale) {
      const box = o.type === "line" ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, (b[2] - b[0]) / 2, (b[3] - b[1]) / 2] : b;
      if (o.pattern) {
        const p2 = { ...DEFAULTS.pattern, ...o.pattern };
        const code = 3 + PATTERNS.indexOf(p2.kind);
        const s2 = style0(box, angle);
        s2.v.set(
          [code, p2.strands, p2.gaps, p2.angle * D2R2, p2.spacing * scale, p2.weight, p2.origin[0], p2.origin[1]],
          3
        );
        return s2;
      }
      const r = part.ramp;
      if (!r) return solidStyle(box, o.type === "line" ? 0 : angle);
      const s = style0(box, angle);
      s.v.set([r.radial ? FILL.radial : FILL.linear, r.from, r.to, r.angle * D2R2, 0, 0, 0, 0], 3);
      return s;
    }
    function maskShape(m, t) {
      const [cx, cy] = apply(t, m.x + m.w / 2, m.y + m.h / 2);
      const kind = m.type === "ellipse" ? 1 : m.type === "triangle" ? 3 : 0;
      const local2 = m.points ?? [m.x + m.w / 2, m.y, m.x + m.w, m.y + m.h, m.x, m.y + m.h];
      const q = [];
      for (let i = 0; i < 6; i += 2)
        q.push((local2[i] - m.x - m.w / 2) * t.s, (local2[i + 1] - m.y - m.h / 2) * t.s);
      masks.push(
        kind,
        cx,
        cy,
        m.w / 2 * t.s,
        m.h / 2 * t.s,
        t.angle + (m.rotate ?? 0) * D2R2,
        (m.corner ?? 0) * t.s,
        ...q,
        0,
        0
      );
    }
    return { data: data.subarray(0, n * STRIDE), count: n, items, masks: Float32Array.from(masks) };
  }
  function style0(box, angle) {
    const v = new Float32Array(15);
    v[0] = angle;
    v[1] = box[0];
    v[2] = box[1];
    v[11] = box[0];
    v[12] = box[1];
    v[13] = box[2];
    v[14] = box[3];
    return { v };
  }
  function solidStyle(box, angle) {
    const s = style0(box, angle);
    s.v[4] = 1;
    s.v[5] = 1;
    return s;
  }

  // src/shader.js
  function buildObjectShader(p2, st2) {
    st2.stride = STRIDE;
    st2.maskFloats = MASK_FLOATS;
    return p2.buildColorShader(objectShader, { p: p2, st: st2 });
  }
  function objectShader() {
    const data = p.uniformTexture(() => st.data);
    const rows = p.uniformFloat(() => st.rows);
    const first = p.uniformFloat(() => st.first);
    const amount2 = p.uniformFloat(() => st.amount);
    const grow = p.uniformFloat(() => st.grow);
    const px = p.uniformFloat(() => st.px);
    const pin = p.uniformFloat(() => st.pin);
    const atlas = p.uniformTexture(() => st.atlas);
    const masks = p.uniformTexture(() => st.masks);
    const maskRows = p.uniformFloat(() => st.maskRows);
    let wp = p.sharedVec2();
    let wq = p.sharedVec2();
    let g0 = p.sharedVec4();
    let g1 = p.sharedVec4();
    let g2 = p.sharedVec4();
    let s0 = p.sharedVec4();
    let s1 = p.sharedVec4();
    let s2 = p.sharedVec4();
    let c0 = p.sharedVec4();
    let c1 = p.sharedVec4();
    p.objectInputs.begin();
    const v = (p.instanceIndex + first + 0.5) / rows;
    const D = (j) => dec(p.getTexture(data, p.vec2((j + 0.5) / st.stride, v)));
    const T = (k2) => p.vec3(D(k2 * 3), D(k2 * 3 + 1), D(k2 * 3 + 2));
    const t0 = T(0);
    const t1 = T(1);
    const t2 = T(2);
    const t3 = T(3);
    const t4 = T(4);
    const t5 = T(5);
    const t6 = T(6);
    const t7 = T(7);
    const t8 = T(8);
    const t9 = T(9);
    const t10 = T(10);
    const t11 = T(11);
    const kind = t0.x;
    const a = p.vec2(t0.y, t0.z);
    const b = p.vec2(t1.x, t1.y);
    const c3 = p.vec2(t1.z, t2.x);
    const isSeg = 1 - p.step(0.5, p.abs(kind - 2));
    const isTri = 1 - p.step(0.5, p.abs(kind - 3));
    const isBox = 1 - isSeg - isTri;
    const loSeg = p.min(a, b) - t1.z;
    const hiSeg = p.max(a, b) + t1.z;
    const loTri = p.min(p.min(a, b), c3);
    const hiTri = p.max(p.max(a, b), c3);
    const pad = 1.5 * px + p.max(grow, 0);
    const lo = loSeg * isSeg + loTri * isTri + a * isBox - pad;
    const hi = hiSeg * isSeg + hiTri * isTri + (a + b) * isBox + pad;
    const corner = p.vec2(p.objectInputs.position.x + 0.5, p.objectInputs.position.y + 0.5);
    const w = p.mix(lo, hi, corner);
    const ang = t4.x;
    const cen = p.vec2(t4.y, t4.z);
    const d0 = w - cen;
    const cs = p.cos(ang);
    const sn = p.sin(ang);
    const q = p.vec2(cen.x + cs * d0.x - sn * d0.y, cen.y + sn * d0.x + cs * d0.y);
    wp = w;
    wq = q;
    g0 = p.vec4(kind, a.x, a.y, b.x);
    g1 = p.vec4(b.y, t1.z, t2.x, t2.y);
    g2 = p.vec4(t2.z, t3.x, t3.y, t3.z);
    s0 = p.vec4(t5.x, t5.y, t5.z, t6.x);
    s1 = p.vec4(t6.y, t6.z, t7.x, t7.y);
    s2 = p.vec4(t7.z, t8.x, t8.y, t8.z);
    c0 = p.vec4(t9.x, t9.y, t9.z, t10.x);
    c1 = p.vec4(t10.y, t10.z, t11.x, t11.y);
    p.objectInputs.position.x = q.x;
    p.objectInputs.position.y = q.y;
    p.objectInputs.end();
    p.finalColor.begin();
    const cd = wq - p.vec2(c0.x, c0.y);
    const ccs = p.cos(c1.x);
    const csn = p.sin(c1.x);
    const cl = p.vec2(ccs * cd.x + csn * cd.y, ccs * cd.y - csn * cd.x);
    const chb = p.vec2(c0.z, c0.w);
    const ccr = p.min(c1.y, p.min(chb.x, chb.y));
    const cqq = p.abs(cl) - chb + ccr;
    const clipD = p.length(p.max(cqq, 0)) + p.min(p.max(cqq.x, cqq.y), 0) - ccr;
    if (clipD > 0) {
      p.discard();
    }
    if (c1.w > 0.5) {
      let md = 1e9;
      for (let i = 0; i < 64; i++) {
        if (i < c1.w) {
          const mv = (c1.z + i + 0.5) / maskRows;
          const M = (j) => dec(p.getTexture(masks, p.vec2((j + 0.5) / st.maskFloats, mv)));
          const m02 = p.vec4(M(0), M(1), M(2), 0);
          const m1 = p.vec4(M(3), M(4), M(5), 0);
          const m2 = p.vec4(M(6), M(7), M(8), 0);
          const m3 = p.vec4(M(9), M(10), M(11), 0);
          const m4 = p.vec4(M(12), 0, 0, 0);
          const md0 = wq - p.vec2(m02.y, m02.z);
          const mcs = p.cos(m1.z);
          const msn = p.sin(m1.z);
          const ml = p.vec2(mcs * md0.x + msn * md0.y, mcs * md0.y - msn * md0.x);
          const mh = p.max(p.vec2(m1.x, m1.y), p.vec2(1e-6, 1e-6));
          const mr = p.min(m2.x, p.min(mh.x, mh.y));
          const mq = p.abs(ml) - mh + mr;
          const dR = p.length(p.max(mq, 0)) + p.min(p.max(mq.x, mq.y), 0) - mr;
          const mk0 = p.length(ml / mh);
          const mk1 = p.max(p.length(ml / (mh * mh)), 1e-6);
          const dE = mk0 * (mk0 - 1) / mk1;
          const ta = p.vec2(m2.y, m2.z);
          const tb = p.vec2(m3.x, m3.y);
          const tc = p.vec2(m3.z, m4.x);
          const te0 = tb - ta;
          const te1 = tc - tb;
          const te2 = ta - tc;
          const ts = p.sign(te0.x * te2.y - te0.y * te2.x);
          const s0t = ts * ((ml.x - ta.x) * te0.y - (ml.y - ta.y) * te0.x);
          const s1t = ts * ((ml.x - tb.x) * te1.y - (ml.y - tb.y) * te1.x);
          const s2t = ts * ((ml.x - tc.x) * te2.y - (ml.y - tc.y) * te2.x);
          const dT = 0 - p.min(s0t, p.min(s1t, s2t));
          const isE = 1 - p.step(0.5, p.abs(m02.x - 1));
          const isT = 1 - p.step(0.5, p.abs(m02.x - 3));
          const dm = dR * (1 - isE - isT) + dE * isE + dT * isT;
          md = p.min(md, dm);
        }
      }
      if (md > 0) {
        p.discard();
      }
    }
    const k = g0.x;
    const A = p.vec2(g0.y, g0.z);
    const B = p.vec2(g0.w, g1.x);
    const hb = p.abs(B) * 0.5;
    const ctr = A + hb;
    const r1 = g1.y;
    const r2 = g1.z;
    const dl = wp - ctr;
    const bq = p.abs(dl) - hb + p.min(r1, p.min(hb.x, hb.y));
    const rr = p.min(r1, p.min(hb.x, hb.y));
    const dRect = p.length(p.max(bq, 0)) + p.min(p.max(bq.x, bq.y), 0) - rr;
    const sab = p.max(hb, p.vec2(1e-6, 1e-6));
    const k0 = p.length(dl / sab);
    const k1 = p.max(p.length(dl / (sab * sab)), 1e-6);
    const dEll = k0 * (k0 - 1) / k1;
    const ihb = p.max(hb - r1 * 0.5, p.vec2(0, 0));
    const irr = p.min(r2, p.min(ihb.x, ihb.y));
    const iq = p.abs(dl) - ihb + irr;
    const dRectLine = p.abs(p.length(p.max(iq, 0)) + p.min(p.max(iq.x, iq.y), 0) - irr) - r1 * 0.5;
    const isab = p.max(ihb, p.vec2(1e-6, 1e-6));
    const ik0 = p.length(dl / isab);
    const ik1 = p.max(p.length(dl / (isab * isab)), 1e-6);
    const dEllLine = p.abs(ik0 * (ik0 - 1) / ik1) - r1 * 0.5;
    const pa = wp - A;
    const ba = B - A;
    const hseg = p.clamp(p.dot(pa, ba) / p.max(p.dot(ba, ba), 1e-6), 0, 1);
    const dSeg = p.length(pa - ba * hseg) - r1;
    const C = p.vec2(g1.y, g1.z);
    const e0 = B - A;
    const e1 = C - B;
    const e2 = A - C;
    const w0 = wp - A;
    const w1 = wp - B;
    const w2 = wp - C;
    const q0 = w0 - e0 * p.clamp(p.dot(w0, e0) / p.max(p.dot(e0, e0), 1e-6), 0, 1);
    const q1 = w1 - e1 * p.clamp(p.dot(w1, e1) / p.max(p.dot(e1, e1), 1e-6), 0, 1);
    const q2 = w2 - e2 * p.clamp(p.dot(w2, e2) / p.max(p.dot(e2, e2), 1e-6), 0, 1);
    const tsg = p.sign(e0.x * e2.y - e0.y * e2.x);
    const m0 = p.min(p.dot(q0, q0), p.min(p.dot(q1, q1), p.dot(q2, q2)));
    const sg0 = tsg * (w0.x * e0.y - w0.y * e0.x);
    const sg1 = tsg * (w1.x * e1.y - w1.y * e1.x);
    const sg2 = tsg * (w2.x * e2.y - w2.y * e2.x);
    const inside2 = p.step(0, p.min(sg0, p.min(sg1, sg2)));
    const dTri = p.sqrt(m0) * (1 - 2 * inside2);
    const sel = (i) => 1 - p.step(0.5, p.abs(k - i));
    const d = dRect * sel(0) + dEll * sel(1) + dSeg * sel(2) + dTri * sel(3) + dRectLine * sel(5) + dEllLine * sel(6);
    const lineLike = sel(2) + sel(5) + sel(6);
    const thin = lineLike * (1 - p.step(2 * px, r1 * (1 + sel(2))));
    const hard = 1 - p.step(0, d - grow);
    const soft = p.clamp(0.5 - (d - grow) / px, 0, 1);
    const uvA = p.vec2(g2.x, g2.y);
    const uvB = p.vec2(g2.z, g2.w);
    const uvLo = p.min(uvA, uvB);
    const uvHi = p.max(uvA, uvB);
    const guv = p.mix(uvA, uvB, p.clamp((wp - A) / p.max(B, p.vec2(1e-6, 1e-6)), 0, 1));
    let gl = p.getTexture(atlas, guv).r;
    if (k > 3.5 && k < 4.5 && p.abs(grow) > 1e-4) {
      const du = (uvB - uvA) / p.max(B, p.vec2(1e-6, 1e-6)) * p.abs(grow);
      const rpx = p.abs(grow) / px;
      const rings = p.clamp(p.ceil(rpx / 2), 1, 6);
      const dirs = p.clamp(p.ceil(3.1416 * rpx), 8, 48);
      let lo2 = gl;
      let hi2 = gl;
      for (let j = 1; j < 7; j++) {
        if (j < rings + 0.5) {
          const rr2 = j / rings;
          const nd = p.max(8, p.ceil(dirs * rr2));
          for (let i = 0; i < 48; i++) {
            if (i < nd) {
              const an = (i + 0.5 * p.mod(j, 2)) * (6.2831853 / nd);
              const v8 = p.getTexture(
                atlas,
                p.clamp(guv + du * rr2 * p.vec2(p.cos(an), p.sin(an)), uvLo, uvHi)
              ).r;
              lo2 = p.min(lo2, v8);
              hi2 = p.max(hi2, v8);
            }
          }
        }
      }
      gl = p.mix(lo2, hi2, p.step(0, grow));
    }
    const glyphCut = p.mix(gl, p.step(0.5, gl), p.step(p.fwidth(gl), 0.5));
    let m = p.mix(hard, soft, thin);
    m = p.mix(m, glyphCut, sel(4)) * g1.w;
    const fs = s0.x;
    const sc = p.vec2(s2.x, s2.y);
    const sh = p.max(p.vec2(s2.z, s2.w), p.vec2(1e-6, 1e-6));
    const lq = (wp - sc) / sh;
    const gdir = p.vec2(p.cos(s0.w), p.sin(s0.w));
    const tLin = p.clamp(p.dot(lq, gdir) / (p.abs(gdir.x) + p.abs(gdir.y)) * 0.5 + 0.5, 0, 1);
    const tRad = p.clamp(p.length(lq), 0, 1);
    const isRad = 1 - p.step(0.5, p.abs(fs - 2));
    const isGrad = p.step(0.5, fs) * (1 - p.step(2.5, fs));
    const ramp = p.mix(1, p.mix(s0.y, s0.z, p.mix(tLin, tRad, isRad)), isGrad);
    let pat = 1;
    if (fs > 2.5) {
      pat = cutPattern(fs, wp - sc, s0, s1, sh, d, grow, px);
      m = m * p.mix(s0.z, s0.y, pat);
    }
    const ko = 1 - p.step(1e-6, amount2);
    p.finalColor.set(p.vec4(amount2 * ramp, pin, 0, m * p.mix(1, ramp, ko)));
    p.finalColor.end();
    function cutPattern(code, qq, f0, f1, half, dist, gr, pxs) {
      const sp = p.max(f1.x, 0.5);
      const wt = p.clamp(f1.y, 0.02, 0.98);
      const gp = gr / sp;
      const cg = 2 * gp;
      const dir = p.vec2(p.cos(f0.w), p.sin(f0.w));
      const nrm = p.vec2(0 - dir.y, dir.x);
      const qs = qq / sp;
      const wob = (vn(qs * 0.35) - 0.5) * 0.35;
      const vary = 0.7 + 0.6 * vn(qs * 0.18 + 7);
      const org = (p.vec2(f1.z, f1.w) * 2 - 1) * half;
      const dd = qq - org;
      const an = p.atan(dd.y, dd.x);
      const r = p.length(dd);
      const w22 = p.vec2(p.dot(qs, dir), p.dot(qs, nrm));
      const id = (i) => 1 - p.step(0.5, p.abs(code - i));
      let out = 0;
      if (code < 3.5) {
        out = cut(p.dot(qs, nrm) + wob, wt * vary, cg);
      } else if (code < 4.5) {
        out = p.max(cut(p.dot(qs, nrm) + wob, wt * vary, cg), cut(p.dot(qs, dir) + wob, wt * (1.7 - vary), cg));
      } else if (code < 5.5) {
        out = cut((0 - dist) / sp + wob * 0.6, wt * vary, cg);
      } else if (code < 6.5) {
        const cc = p.floor(qs);
        const l = p.fract(qs) - 0.5 - (p.vec2(h21(cc), h21(cc + 17)) - 0.5) * 0.5;
        const rad = p.sqrt(wt / 3.14159) * (0.55 + 0.9 * h21(cc + 3));
        const e = p.length(l) - rad - gp;
        const aa = p.fwidth(e);
        out = 1 - p.smoothstep(0 - aa, aa, e);
      } else if (code < 7.5) {
        const along = p.dot(qs, dir);
        const across = p.dot(qs, nrm);
        const u = across + 2.2 * vn(p.vec2(along * 0.05, across * 0.22)) + 0.5 * vn(qs * 0.6);
        out = cut(u, wt * (0.35 + 1.1 * vn(p.vec2(along * 0.12, u * 0.9))), cg);
      } else if (code < 8.5) {
        const wc = w22 / 4;
        const cc = p.floor(wc);
        const f = p.fract(wc);
        const hz = 1 - p.step(1, p.mod(cc.x + cc.y, 2));
        const ln = p.mix(cut(w22.x + wob * 0.2, wt, cg), cut(w22.y + wob * 0.2, wt, cg), hz);
        const e = p.min(p.min(f.x, 1 - f.x), p.min(f.y, 1 - f.y));
        out = ln * p.smoothstep(0.05, 0.09, e);
      } else if (code < 9.5) {
        out = cut(fbm(qq / (sp * 14)) * 7, wt * 0.7, cg);
      } else if (code < 10.5) {
        const e = dd * p.vec2(0.8, 1);
        out = cut(p.length(e) / sp + 1.2 * vn(e / (sp * 6)) + 0.4 * vn(e / (sp * 2)), wt * vary, cg);
      } else if (code < 11.5) {
        const rowH = 2.4;
        const bw = 5.5;
        const row = p.floor(w22.y / rowH);
        const fy = p.fract(w22.y / rowH);
        const fx = p.fract(w22.x / bw + 0.5 * p.mod(row, 2));
        const mm = p.min(p.min(fx, 1 - fx) * bw, p.min(fy, 1 - fy) * rowH) + (vn(qs * 0.7) - 0.5) * 0.25;
        const mor = (1 - wt) * 0.6 + 0.08 - gp;
        const aa = p.fwidth(mm);
        out = p.smoothstep(mor - aa, mor + aa, mm);
      } else if (code < 12.5) {
        const u = r / sp * 0.8 + 1.5 * vn(p.vec2(an * 2, r / (sp * 20)));
        const ring = cut(u, wt * (0.5 + 0.8 * vn(p.vec2(u * 0.7, an))), cg);
        const ck = p.abs(p.fract(an / 6.2832 * 5 + 0.3 * vn(p.vec2(r / (sp * 6), 1))) - 0.5);
        out = ring * p.mix(1, p.smoothstep(6e-3, 0.014, ck), p.step(sp * 6, r));
      } else if (code < 13.5) {
        out = cut(an / 6.2832 * p.max(8, p.floor(p.length(half) * 2 / sp)) + wob * 0.15, wt, cg);
      } else if (code < 14.5) {
        out = cut(r / sp + wob * 0.4, wt * vary, cg);
      } else if (code < 15.5) {
        out = cut(r / sp - an / 6.2832 + wob * 0.3, wt, cg);
      } else {
        out = cut(w22.y + 0.7 * p.sin(w22.x * 0.45) + wob * 0.25, wt * vary, cg);
      }
      const pxsp = sp / pxs;
      const avg = p.mix(p.mix(p.mix(wt, wt * (2 - wt), id(4)), p.min(1, wt), id(6)), 0.85, id(11));
      return p.mix(avg, out, p.smoothstep(3, 5, pxsp));
    }
    function cut(u, wt, cg) {
      const ww = p.clamp(wt + cg, 0, 1);
      const f = p.abs(p.fract(u) - 0.5);
      const aa = 0.5 * p.fwidth(u);
      return 1 - p.smoothstep(0.5 - ww * 0.5 - aa, 0.5 - ww * 0.5 + aa, 0.5 - f);
    }
    function dec(c) {
      const b2 = p.floor(c.xyz * 255 + 0.5);
      const sgn = p.step(127.5, b2.x);
      const r = b2.x - 128 * sgn;
      const E = p.floor(r / 2);
      const m2 = (r - 2 * E) * 65536 + b2.y * 256 + b2.z;
      return (1 + m2 / 131072) * p.pow(2, E - 32) * (1 - 2 * sgn) * p.step(0.5, E);
    }
    function h21(pp) {
      let h = p.fract(pp * p.vec2(123.34, 456.21));
      h = h + p.dot(h, h + 45.32);
      return p.fract(h.x * h.y);
    }
    function vn(pp) {
      const i = p.floor(pp);
      let f = p.fract(pp);
      f = f * f * (3 - 2 * f);
      const a0 = h21(i);
      const a1 = h21(i + p.vec2(1, 0));
      const a2 = h21(i + p.vec2(0, 1));
      const a3 = h21(i + p.vec2(1, 1));
      return p.mix(p.mix(a0, a1, f.x), p.mix(a2, a3, f.x), f.y);
    }
    function fbm(pp) {
      return 0.5 * vn(pp) + 0.3 * vn(pp * 2.03 + 5.1) + 0.2 * vn(pp * 4.1 + 9.7);
    }
  }

  // src/render.js
  function batch(items, W, H) {
    const GN = 64;
    const gx = GN / Math.max(W, 1);
    const gy = GN / Math.max(H, 1);
    const cells = Array.from({ length: GN * GN }, () => []);
    const batches = [];
    const last = /* @__PURE__ */ new Map();
    for (const it of items) {
      const [x0, y0, x1, y1] = it.box;
      const i0 = clampi(Math.floor(x0 * gx), GN);
      const i1 = clampi(Math.floor(x1 * gx), GN);
      const j0 = clampi(Math.floor(y0 * gy), GN);
      const j1 = clampi(Math.floor(y1 * gy), GN);
      let b = last.get(it.key);
      let blocked = b === void 0;
      for (let j = j0; j <= j1 && !blocked; j++) {
        for (let i = i0; i <= i1 && !blocked; i++) {
          for (const r2 of cells[j * GN + i]) {
            if (r2.b > /** @type {number} */
            b && r2.x0 < x1 && r2.x1 > x0 && r2.y0 < y1 && r2.y1 > y0) {
              blocked = true;
              break;
            }
          }
        }
      }
      if (blocked) {
        b = batches.length;
        batches.push({ ink: it.ink, items: [] });
        last.set(it.key, b);
      }
      const bi = (
        /** @type {number} */
        b
      );
      batches[bi].items.push(it);
      const r = { b: bi, x0, y0, x1, y1 };
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * GN + i].push(r);
    }
    return batches;
  }
  var clampi = (v, n) => Math.min(n - 1, Math.max(0, v));
  function amountFor(ink, i) {
    if (ink.amounts.every((v) => !(v > 0))) return 0;
    const a = ink.amounts[i];
    return a > 0 ? a : ink.knockout ? 0 : void 0;
  }
  function createRenderer(p2, press) {
    const st2 = {
      data: (
        /** @type {any} */
        null
      ),
      rows: 1,
      first: 0,
      amount: 1,
      grow: 0,
      px: 1,
      pin: 0,
      atlas: (
        /** @type {any} */
        null
      ),
      masks: (
        /** @type {any} */
        null
      ),
      maskRows: 16
    };
    const shader = buildObjectShader(p2, st2);
    const quad = p2.buildGeometry(() => p2.plane(1, 1));
    let dataFb = (
      /** @type {any} */
      null
    );
    let maskFb = (
      /** @type {any} */
      null
    );
    const blank = p2.createFramebuffer({ width: 1, height: 1, density: 1, antialias: false, depth: false });
    function bytes(w, h) {
      const fb = p2.createFramebuffer({
        width: w,
        height: h,
        density: 1,
        format: p2.UNSIGNED_BYTE,
        textureFiltering: p2.NEAREST,
        antialias: false,
        depth: false
      });
      fb.pixels = new Uint8Array(w * h * 4).fill(255);
      return fb;
    }
    function uploadMasks(masks) {
      const n = masks.length / MASK_FLOATS;
      const want = 2 ** Math.ceil(Math.log2(Math.max(16, n)));
      if (!maskFb || maskFb.height !== want) {
        maskFb?.remove();
        maskFb = bytes(MASK_FLOATS, want);
      }
      const px = maskFb.pixels;
      for (let i = 0; i < n * MASK_FLOATS; i++) pack(masks[i], px, i * 4);
      if (n > 0) maskFb.updatePixels();
      st2.masks = maskFb;
      st2.maskRows = want;
    }
    function ensureData(rows) {
      const want = 2 ** Math.ceil(Math.log2(Math.max(64, rows)));
      if (dataFb && dataFb.height === want) return;
      dataFb?.remove();
      dataFb = bytes(STRIDE, want);
      st2.data = dataFb;
      st2.rows = want;
    }
    function draw(scene, opts) {
      const W = p2.width;
      const H = p2.height;
      const batches = batch(scene.items, W, H);
      ensureData(scene.count);
      const px4 = dataFb.pixels;
      const ranges = [];
      let n = 0;
      for (const b of batches) {
        const start = n;
        for (const it of b.items) {
          for (let i = 0; i < it.count; i++) {
            const src = (it.start + i) * STRIDE;
            const dst = (n + i) * STRIDE * 4;
            for (let t = 0; t < STRIDE; t++) pack(scene.data[src + t], px4, dst + t * 4);
          }
          n += it.count;
        }
        ranges.push({ start, count: n - start });
      }
      if (n > 0) dataFb.updatePixels();
      st2.atlas = opts.atlas ?? blank;
      uploadMasks(scene.masks);
      if (press._masters) {
        press.drumSpace(false, true);
        for (const d of press.drums) d.fit();
      }
      for (const drum of press.drums) {
        const fb = drum.framebuffer;
        fb.begin();
        p2.push();
        p2.background(0);
        p2.noStroke();
        p2.fill(255);
        p2.shader(shader);
        let mode = "";
        let pinnedNow = (
          /** @type {boolean | null} */
          null
        );
        batches.forEach((b, bi) => {
          const a = amountFor(b.ink, drum.index);
          if (a === void 0 || ranges[bi].count === 0) return;
          const want = b.ink.knockout || !(b.ink.amounts[drum.index] > 0) ? "cover" : b.ink.mode;
          if (want !== mode) {
            mode = want;
            p2.blendMode(mode === "add" ? p2.LIGHTEST : mode === "invert" ? p2.EXCLUSION : p2.BLEND);
          }
          if (b.ink.pinned !== pinnedNow) {
            pinnedNow = b.ink.pinned;
            p2.resetMatrix();
            if (press._masters) press.applyDrawing(pinnedNow);
            else if (!pinnedNow) press.applyView();
          }
          st2.amount = a;
          const held = b.ink.holdback > 0 && a > 0 && drum.index !== opts.darkest ? b.ink.holdback : 0;
          st2.grow = a === 0 && b.ink.overlap ? -b.ink.overlap : -held;
          const space = press.drumSpace(!!pinnedNow);
          st2.px = 1 / (space.Z * space.d);
          st2.pin = pinnedNow ? 1 : 0;
          st2.first = ranges[bi].start;
          p2.shader(shader);
          p2.model(quad, ranges[bi].count);
        });
        p2.pop();
        fb.end();
        drum.touch();
      }
      return { batches: batches.length, instances: n };
    }
    function remove() {
      dataFb?.remove();
      maskFb?.remove();
      blank.remove();
    }
    return { draw, remove, shader };
  }

  // src/text.js
  var NATIVE_TRACKING = typeof CanvasRenderingContext2D !== "undefined" && "letterSpacing" in CanvasRenderingContext2D.prototype;
  var D2R3 = Math.PI / 180;
  var BUDGET = 16;
  var SQUEEZE_STEP = 0.7;
  var SQUEEZE_MIN = 0.25;
  var SQUEEZE_ROOM = 0.3;
  function createTypesetter(p2, options) {
    const fallback = options.defaultFont ?? "sans-serif";
    const A = options.atlasSize ?? 2048;
    const measure = (
      /** @type {CanvasRenderingContext2D} */
      document.createElement("canvas").getContext("2d")
    );
    const layouts = /* @__PURE__ */ new Map();
    let version = 0;
    const loads = [];
    for (const f of options.fonts ?? []) {
      const face = new FontFace(f.family, `url(${JSON.stringify(f.url)})`, {
        weight: String(f.weight ?? 400),
        style: f.italic ? "italic" : "normal"
      });
      document.fonts.add(face);
      loads.push(
        face.load().then(
          () => fontsChanged(),
          () => console.warn(`riso.artwork: couldn't load the font ${f.family} from ${f.url}`)
        )
      );
    }
    const fontsReady = Promise.all(loads);
    const fontCSS = (st2, size2) => `${st2.italic ? "italic " : ""}${st2.weight} ${size2}px ${JSON.stringify(st2.family)}, ${JSON.stringify(fallback)}, sans-serif`;
    function styleOf(o) {
      const size2 = o.size ?? DEFAULTS.size;
      const [sx, sy] = o.stretch ?? DEFAULTS.stretch;
      return {
        family: o.font ?? fallback,
        weight: o.weight ?? DEFAULTS.weight,
        italic: !!o.italic,
        size: size2,
        tracking: o.tracking ?? 0,
        pitch: size2 * (o.leading ?? DEFAULTS.leading) * sy,
        caps: !!o.caps,
        sx,
        sy
      };
    }
    function breakLines(text2, st2, maxW) {
      const s = st2.caps ? text2.toUpperCase() : text2;
      const key = `${s}\0${fontCSS(st2, 100)}|${st2.size}|${st2.tracking}|${st2.sx}|${Math.round(maxW * 100)}`;
      const hit = layouts.get(key);
      if (hit) return hit;
      measure.font = fontCSS(st2, 100);
      const k = st2.size / 100;
      if (NATIVE_TRACKING) measure.letterSpacing = `${st2.tracking / k / st2.sx}px`;
      const width = (t) => measure.measureText(t).width * k * st2.sx + (NATIVE_TRACKING ? 0 : st2.tracking * [...t].length);
      const out = [];
      for (const para of s.split("\n")) {
        let line = "";
        for (const word of para.split(/(\s+)/)) {
          const next = line + word;
          if (width(next) <= maxW || !line.trim()) {
            line = next;
            continue;
          }
          out.push(line.trimEnd());
          line = word.trimStart();
        }
        out.push(line);
      }
      const lines = out.map((t) => ({
        text: t,
        x: 0,
        y: 0,
        width: Math.max(0, width(t) - (t ? st2.tracking : 0))
      }));
      if (layouts.size > 5e3) layouts.clear();
      layouts.set(key, lines);
      return lines;
    }
    function layout(o) {
      const st2 = styleOf(o);
      const inset = o.inset ?? DEFAULTS.inset;
      const wrap = o.wrap ?? DEFAULTS.wrap;
      const raw = breakLines(o.text ?? "", st2, wrap ? Math.max(1, o.w - 2 * inset) : Number.POSITIVE_INFINITY);
      const align = o.align ?? DEFAULTS.align;
      const top = (o.verticalAlign ?? DEFAULTS.verticalAlign) === "middle" ? (o.h - raw.length * st2.pitch) / 2 : inset;
      const lines = raw.map((l, i) => ({
        text: l.text,
        width: l.width,
        x: align === "center" ? (o.w - l.width) / 2 : align === "right" ? o.w - inset - l.width : inset,
        y: top + (i + 0.8) * st2.pitch
      }));
      return { lines, style: st2 };
    }
    const img = p2.createImage(A, A);
    const actx = (
      /** @type {CanvasRenderingContext2D} */
      img.drawingContext ?? img.canvas.getContext("2d")
    );
    actx.fillStyle = "#000";
    actx.fillRect(0, 0, A, A);
    img.setModified(true);
    const atlas = {
      map: /* @__PURE__ */ new Map(),
      x: 0,
      y: 0,
      row: 0,
      full: false,
      budget: BUDGET,
      pending: false,
      fullKey: "",
      saturated: false,
      // Fonts changed: start over at the next frame.
      reset: false,
      // Sharpness of all type, 1 down to SQUEEZE_MIN, when the atlas can't hold it at full; the view
      // that needed it.
      squeeze: 1,
      squeezeKey: "",
      /** The view the last frame showed, and the area of the pieces it used. */
      key: "",
      used: 0,
      usedKeys: /* @__PURE__ */ new Set(),
      // Starting over bumps the generation; the last piece of each text is kept while it's current.
      gen: 0,
      /** Texts drawn as gray bars this frame because their type wasn't set yet. */
      bars: 0,
      /** @type {Map<string, {e: any, q: number[], gen: number}>} */
      last: /* @__PURE__ */ new Map()
    };
    function piece(key, w, h, drawFn) {
      if (!atlas.usedKeys.has(key)) {
        atlas.usedKeys.add(key);
        atlas.used += (Math.ceil(w) + 2) * (Math.ceil(h) + 2);
      }
      const hit = atlas.map.get(key);
      if (hit) return hit;
      if (atlas.saturated) return null;
      if (atlas.budget <= 0) {
        atlas.pending = true;
        return null;
      }
      const pw = Math.min(A, Math.ceil(w) + 2);
      const ph = Math.min(A, Math.ceil(h) + 2);
      if (atlas.x + pw > A) {
        atlas.x = 0;
        atlas.y += atlas.row;
        atlas.row = 0;
      }
      if (atlas.y + ph > A) {
        atlas.full = true;
        atlas.pending = true;
        return null;
      }
      const x = atlas.x + 1;
      const y = atlas.y + 1;
      atlas.x += pw;
      atlas.row = Math.max(atlas.row, ph);
      actx.save();
      actx.fillStyle = "#000";
      actx.fillRect(x - 1, y - 1, pw, ph);
      actx.beginPath();
      actx.rect(x, y, pw - 2, ph - 2);
      actx.clip();
      actx.translate(x, y);
      actx.fillStyle = "#fff";
      actx.strokeStyle = "#fff";
      drawFn(actx);
      actx.restore();
      img.setModified(true);
      atlas.budget--;
      const e = { u0: x / A, v0: y / A, u1: (x + Math.min(w, pw - 2)) / A, v1: (y + Math.min(h, ph - 2)) / A };
      atlas.map.set(key, e);
      return e;
    }
    function frame(key = "") {
      const sharpen = !atlas.pending && canSharpen();
      atlas.key = key;
      atlas.used = 0;
      atlas.usedKeys.clear();
      atlas.budget = BUDGET;
      atlas.pending = false;
      atlas.bars = 0;
      if (key !== atlas.fullKey) atlas.saturated = false;
      if (atlas.reset) {
        atlas.reset = false;
        atlas.fullKey = "";
        startOver();
      } else if (atlas.full) {
        if (!key || key !== atlas.fullKey) {
          atlas.fullKey = key;
          startOver();
        } else if (atlas.squeeze > SQUEEZE_MIN) {
          atlas.squeeze = Math.max(SQUEEZE_MIN, atlas.squeeze * SQUEEZE_STEP);
          atlas.squeezeKey = key;
          startOver();
        } else atlas.saturated = true;
      } else if (sharpen) {
        atlas.squeeze = Math.min(1, atlas.squeeze / SQUEEZE_STEP);
        startOver();
      }
    }
    function canSharpen() {
      return atlas.squeeze < 1 && atlas.key !== atlas.squeezeKey && atlas.used / (A * A) < SQUEEZE_ROOM;
    }
    function startOver() {
      atlas.budget = Infinity;
      atlas.saturated = false;
      atlas.map.clear();
      atlas.gen++;
      atlas.x = atlas.y = atlas.row = 0;
      atlas.full = false;
      actx.fillStyle = "#000";
      actx.fillRect(0, 0, A, A);
      img.setModified(true);
    }
    function fontsChanged() {
      layouts.clear();
      version++;
      atlas.reset = true;
    }
    const onFonts = () => fontsChanged();
    document.fonts?.addEventListener?.("loadingdone", onFonts);
    function emitText(o, t, emit, env) {
      const { lines, style: st2 } = layout(o);
      const [cx, cy] = apply(t, o.x + o.w / 2, o.y + o.h / 2);
      const s = t.s;
      const hw = o.w / 2 * s;
      const hh = o.h / 2 * s;
      const angle = t.angle + (o.rotate ?? 0) * D2R3;
      const x0 = cx - hw;
      const y0 = cy - hh;
      const outline = o.outline && o.outline.width > 0 ? o.outline : null;
      const m = st2.size * 0.3 + (outline ? outline.width : 0) + Math.max(Math.abs(o.overlap ?? 0), o.holdback ?? 0);
      const area = lines.length ? [
        Math.min(...lines.map((l) => l.x)) - m,
        Math.min(...lines.map((l) => l.y)) - st2.size * st2.sy - m,
        Math.max(...lines.map((l) => l.x + l.width)) + m,
        Math.max(...lines.map((l) => l.y)) + st2.size * 0.35 * st2.sy + m
      ] : [0, 0, o.w, o.h];
      if (area[2] <= area[0] || area[3] <= area[1]) return;
      const ax = ((area[0] + area[2]) / 2 - o.w / 2) * s;
      const ay = ((area[1] + area[3]) / 2 - o.h / 2) * s;
      const rcx = cx + Math.cos(angle) * ax - Math.sin(angle) * ay;
      const rcy = cy + Math.sin(angle) * ax + Math.cos(angle) * ay;
      const rhw = (area[2] - area[0]) / 2 * s;
      const rhh = (area[3] - area[1]) / 2 * s;
      const box = [rcx - rhw, rcy - rhh, rcx + rhw, rcy + rhh];
      if (!env.visible(rcx, rcy, rhw, rhh, angle)) return;
      const dev = env.devicePx * s;
      const fillParts = outline?.only ? [] : env.inkOf(o);
      const outlineParts = outline ? outline.swatch ? env.swatchInk(outline.swatch) : env.inkOf(o) : [];
      if (outline?.swatch) for (const part of outlineParts) part.ink = { ...part.ink, holdback: 0 };
      const styleOf2 = (part) => env.styleOf?.(part, [cx, cy, hw, hh], angle) ?? solidStyle([cx, cy, hw, hh], angle);
      if (st2.size * dev < 6) {
        for (const part of fillParts.length ? fillParts : outlineParts) {
          emit.style = styleOf2(part);
          emit.item(part.ink, box, () => {
            for (const l of lines) {
              if (l.width > 0)
                emit.push(
                  KIND.rect,
                  x0 + l.x * s,
                  y0 + (l.y - 0.45 * st2.size) * s,
                  l.width * s,
                  st2.size * 0.5 * s,
                  0,
                  0,
                  0.7
                );
            }
          });
        }
        return;
      }
      const res = 2 ** (Math.ceil(2 * Math.log2(Math.max(dev, 1 / 64))) / 2) * atlas.squeeze;
      let crop = area;
      if (Math.max(crop[2] - crop[0], crop[3] - crop[1]) * res > A / 2) {
        const vis = env.visible(rcx, rcy, rhw, rhh, angle);
        if (!vis) return;
        const v = vis.map((x, i) => x / s + area[i % 2]);
        crop = [
          Math.max(crop[0], v[0]),
          Math.max(crop[1], v[1]),
          Math.min(crop[2], v[2]),
          Math.min(crop[3], v[3])
        ];
        if (crop[2] <= crop[0] || crop[3] <= crop[1]) return;
      }
      const [qx0, qy0, qx1, qy1] = crop;
      const scale = Math.min(res, (A - 2) / Math.max(qx1 - qx0, 1e-6), (A / 2 - 2) / Math.max(qy1 - qy0, 1e-6));
      const pw = (qx1 - qx0) * scale;
      const ph = (qy1 - qy0) * scale;
      const linesKey = lines.map((l) => l.text).join("\n");
      const pieceFor = (stroke) => piece(
        `${fontCSS(st2, st2.size)}|${st2.tracking}|${st2.sx}|${st2.sy}|${stroke ? outline?.width : 0}|${o.w}|${o.h}|${o.align}|${o.verticalAlign}|${o.inset}|${scale}|${qx0},${qy0},${qx1},${qy1}|${linesKey}`,
        pw,
        ph,
        (c) => {
          c.scale(scale, scale);
          c.translate(-qx0, -qy0);
          c.font = fontCSS(st2, st2.size);
          if (stroke && outline) {
            c.lineJoin = "round";
            c.lineWidth = outline.width / Math.sqrt(st2.sx * st2.sy);
          }
          for (const l of lines) {
            c.save();
            c.translate(l.x, l.y);
            c.scale(st2.sx, st2.sy);
            const tr = st2.tracking / st2.sx;
            if (NATIVE_TRACKING) c.letterSpacing = `${tr}px`;
            put(c, l.text, tr, stroke);
            c.restore();
          }
        }
      );
      const idFor = (stroke) => `${fontCSS(st2, st2.size)}|${st2.tracking}|${st2.sx}|${st2.sy}|${stroke ? outline?.width : 0}|${o.w}|${o.h}|${o.align}|${o.verticalAlign}|${o.inset}|${linesKey}`;
      const emitParts = (parts, stroke) => {
        if (!parts.length) return;
        const id = idFor(stroke);
        let e = pieceFor(stroke);
        let q = [qx0, qy0, qx1, qy1];
        if (e) {
          if (atlas.last.size > 5e3) atlas.last.clear();
          atlas.last.set(id, { e, q, gen: atlas.gen });
        } else {
          const last = atlas.last.get(id);
          if (last && last.gen === atlas.gen) ({ e, q } = last);
          else atlas.bars++;
        }
        for (const part of parts) {
          emit.style = styleOf2(part);
          emit.item(part.ink, box, () => {
            if (!e) {
              for (const l of lines) {
                if (l.width > 0)
                  emit.push(
                    KIND.rect,
                    x0 + l.x * s,
                    y0 + (l.y - 0.45 * st2.size) * s,
                    l.width * s,
                    st2.size * 0.5 * s,
                    0,
                    0,
                    0.35
                  );
              }
              return;
            }
            emit.push(
              KIND.glyph,
              x0 + q[0] * s,
              y0 + q[1] * s,
              (q[2] - q[0]) * s,
              (q[3] - q[1]) * s,
              0,
              0,
              1,
              e.u0,
              e.v0,
              e.u1,
              e.v1
            );
          });
        }
      };
      emitParts(fillParts, false);
      emitParts(outlineParts, true);
    }
    return {
      layout,
      emitText,
      frame,
      fontsReady,
      get version() {
        return version;
      },
      /** Type still to set, or to set sharper: draw again. */
      get pending() {
        return atlas.pending || canSharpen();
      },
      /** Texts drawn as gray bars in the last frame, waiting for their type. */
      get bars() {
        return atlas.bars;
      },
      /** How sharp type is set: 1, or less while the atlas can't hold the view's type. */
      get squeeze() {
        return atlas.squeeze;
      },
      atlas: img,
      fontsChanged,
      /** Stops listening for fonts. */
      remove() {
        document.fonts?.removeEventListener?.("loadingdone", onFonts);
      }
    };
  }
  function put(c, s, tr, stroke) {
    const draw = (t, x2) => stroke ? c.strokeText(t, x2, 0) : c.fillText(t, x2, 0);
    if (!tr || NATIVE_TRACKING) {
      draw(s, 0);
      return;
    }
    let x = 0;
    for (const ch of s) {
      draw(ch, x);
      x += c.measureText(ch).width + tr;
    }
  }

  // src/artwork.js
  function ready(artwork2, options) {
    if (artwork2 && typeof artwork2 === "object" && PARSED.has(artwork2)) return artwork2;
    const r = parse(artwork2, { limits: options.limits });
    if (!r.artwork)
      throw new Error(`riso.artwork: ${r.errors.map((e) => `${e.path}: ${e.message}`).join("; ")}`);
    return r.artwork;
  }
  var Placed = class {
    /**
     * @param {Art} art
     * @param {any} artwork
     * @param {PlaceOptions} options
     */
    constructor(art, artwork2, options) {
      this.art = art;
      this.artwork = artwork2;
      this.x = options.x ?? 0;
      this.y = options.y ?? 0;
      this.scale = options.scale ?? 1;
      this.rotate = options.rotate ?? 0;
      this.pinned = options.pinned ?? false;
      this.frame = options.frame ?? true;
    }
    /**
     * Moves, scales or turns it.
     * @param {PlaceOptions} options
     */
    move(options) {
      let moved = false;
      for (
        const k of
        /** @type {const} */
        ["x", "y", "scale", "rotate", "pinned", "frame"]
      ) {
        if (options[k] !== void 0 && /** @type {any} */
        this[k] !== options[k]) {
          this[k] = options[k];
          moved = true;
        }
      }
      if (moved) this.art.changed();
    }
    /**
     * Replaces its artwork (after an edit). Like place(): parsed artwork as it is, anything else
     * parsed now (throws if it doesn't).
     * @param {any} artwork
     * @param {ParseOptions} [options]
     */
    set(artwork2, options = {}) {
      this.artwork = ready(artwork2, options);
      this.art.changed();
    }
    /** Takes it off the press. */
    remove() {
      this.art.unplace(this);
    }
  };
  var Art = class {
    /**
     * @param {any} press A riso.strands press.
     * @param {ArtOptions} [options]
     */
    constructor(press, options = {}) {
      this.press = press;
      this.p = press.p;
      this.placed = [];
      this.version = 0;
      this.lastKey = "";
      this.stats = { batches: 0, instances: 0, drawn: false, pending: false };
      this.renderer = createRenderer(this.p, press);
      this.type = createTypesetter(this.p, options);
      this.waiting = [];
      this.settled = false;
    }
    /**
     * Resolves once the fonts are loaded and a draw has finished every piece of type on screen.
     * Keep calling draw() (each frame) meanwhile.
     * @returns {Promise<void>}
     */
    async ready() {
      await this.type.fontsReady;
      if (this.settled) return;
      await new Promise((resolve) => this.waiting.push(() => resolve(void 0)));
    }
    /**
     * The topmost object of a placement at a point (the press's units on the sheet, or canvas
     * pixels if pinned): `{ object, path, groups }`, or null. Respects turns, clips and masks;
     * skips mask shapes, and locked objects unless `locked: true`. Type is hit by its lines.
     * @param {Placed} placed
     * @param {number} x
     * @param {number} y
     * @param {{locked?: boolean}} [options]
     */
    hit(placed, x, y, options = {}) {
      return hitTest(placed, x, y, this.press.units, {
        locked: options.locked,
        byLines: (o) => this.type.layout(o).lines
      });
    }
    /**
     * An object's box (in its parent's artwork units) and the four corners where it prints (the
     * press's units, or canvas pixels if pinned), by its path from hit().
     * @param {Placed} placed
     * @param {number[]} path
     */
    bounds(placed, path) {
      return boundsOf(placed, path, this.press.units);
    }
    /**
     * The topmost placement at a point: inside its root frame, or on one of its objects.
     * @param {number} x
     * @param {number} y
     * @param {{pinned?: boolean}} [options] Look at pinned placements (canvas pixels) instead.
     */
    placedAt(x, y, options = {}) {
      for (let i = this.placed.length - 1; i >= 0; i--) {
        const pl = this.placed[i];
        if (!!pl.pinned !== !!options.pinned) continue;
        const f = placementFrame(pl, this.press.units);
        if (f.root) {
          if (inside({ ...f.root, type: "rect", x: f.root.x ?? 0, y: f.root.y ?? 0 }, f.in(x, y))) return pl;
        } else if (this.hit(pl, x, y, { locked: true })) return pl;
      }
      return null;
    }
    /**
     * A text object's lines as they print: each line's text, left edge, baseline and width, in
     * artwork units from the text box's top-left. Measures without drawing.
     * @param {any} textObject
     */
    layoutText(textObject) {
      return this.type.layout(textObject).lines;
    }
    /**
     * Places artwork on the press: as it is if it came out of `parse()`, else parsed now with
     * `options.limits` (default `LIMITS`); throws if it doesn't parse. Parse untrusted artwork
     * yourself with `{ untrusted: true }` first.
     * @param {any} artwork
     * @param {PlaceOptions & ParseOptions} [options]
     */
    place(artwork2, options = {}) {
      const pl = new Placed(this, ready(artwork2, options), options);
      this.placed.push(pl);
      this.changed();
      return pl;
    }
    /** @param {Placed} pl */
    unplace(pl) {
      const i = this.placed.indexOf(pl);
      if (i >= 0) this.placed.splice(i, 1);
      this.changed();
    }
    /**
     * Sets the drawing order (first is drawn first, so last is on top). Placements left out keep
     * their order, after these.
     * @param {Placed[]} list
     */
    order(list2) {
      const rest = this.placed.filter((p2) => !list2.includes(p2));
      const next = [...list2.filter((p2) => this.placed.includes(p2)), ...rest];
      if (next.every((p2, i) => p2 === this.placed[i])) return;
      this.placed = next;
      this.changed();
    }
    changed() {
      this.version++;
      this.settled = false;
    }
    /** The drum that prints darkest (rich blacks hold the other inks back from it). */
    darkest() {
      let best = 0;
      let L = Infinity;
      for (const d of this.press.drums) {
        if (d.visible === false) continue;
        const l = this.press.lightness(d.index);
        if (l < L) {
          L = l;
          best = d.index;
        }
      }
      return best;
    }
    /**
     * Draws every placement into the drums, replacing what they held. Skipped when nothing
     * changed: not the placements, the view, the canvas, nor the drums since.
     */
    draw() {
      const press = this.press;
      const p2 = this.p;
      const v = press.view;
      const darkest = this.darkest();
      const region = press._masters ? (press.drumSpace(false, true), press._region) : null;
      const where = region && !this.placed.some((pl) => pl.pinned) ? [region.at, region.scale, region.w, region.h] : [v.x, v.y, v.zoom, region && [region.at, region.scale]];
      const keyNow = () => JSON.stringify([
        this.version,
        this.type.version,
        where,
        p2.width,
        p2.height,
        press.drumDensity(),
        darkest,
        press.drums.map((d) => d.version)
      ]);
      const key = keyNow();
      if (key === this.lastKey) {
        this.stats.drawn = false;
        return;
      }
      const k = press.pxPerUnit() / press.density();
      this.type.frame(
        JSON.stringify([this.version, this.type.version, where, p2.width, p2.height, press.drumDensity()])
      );
      const scene = buildScene(this.placed, {
        W: p2.width,
        H: p2.height,
        k,
        units: press.units,
        view: v,
        drums: press.drums.length,
        darkest,
        drumOf: (name) => press.drums.find((d) => d.inkName === name)?.index ?? -1,
        drumDensity: press.drumDensity(),
        // Drum pixels per drawing unit, for setting type sharp enough for the drums.
        // The region in drawing px: sheet pixels at zoom 1, from the canvas's center.
        area: region ? [
          region.at[0] - p2.width / 2,
          region.at[1] - p2.height / 2,
          region.at[0] - p2.width / 2 + region.w / region.scale,
          region.at[1] - p2.height / 2 + region.h / region.scale
        ] : void 0,
        devicePx: region ? (pinned) => {
          const sp = press.drumSpace(pinned);
          return sp.Z * sp.d;
        } : void 0,
        text: (o, t, emit, env) => this.type.emitText(o, t, emit, env)
      });
      const r = this.renderer.draw(scene, { darkest, atlas: this.type.atlas });
      const pending = this.type.pending;
      this.settled = !pending;
      this.stats = { ...r, drawn: true, pending };
      this.lastKey = pending ? "" : keyNow();
      if (!pending && this.waiting.length) {
        this.type.fontsReady.then(() => {
          for (const w of this.waiting.splice(0)) w();
        });
      }
    }
    /**
     * Sets all type again, as if a font had just loaded. Fonts the page loads (a stylesheet,
     * `FontFace`) are noticed by themselves as they finish loading; call this after anything else
     * that changes how a font measures or draws.
     */
    fontsChanged() {
      this.type.fontsChanged();
      this.settled = false;
    }
    /** Frees the GPU resources and stops listening for fonts. */
    remove() {
      this.waiting = [];
      this.type.remove();
      this.renderer.remove();
    }
  };

  // src/prototype.js
  var PATTERN_NAMES = {
    lines: "lines",
    cross: "crosshatch",
    contour: "contour",
    stipple: "stipple",
    wood: "woodgrain",
    ripple: "ripple",
    rays: "rays",
    waves: "waves",
    weave: "weave",
    topo: "topographic",
    fingerprint: "fingerprint",
    brick: "brick",
    rings: "rings",
    spiral: "spiral"
  };
  var ORIGINS = {
    nw: [0, 0],
    n: [0.5, 0],
    ne: [1, 0],
    w: [0, 0.5],
    c: [0.5, 0.5],
    e: [1, 0.5],
    sw: [0, 1],
    s: [0.5, 1],
    se: [1, 1]
  };
  function fromPrototype(card, options) {
    const mm = options.unitsPerMm ?? 96 / 25.4;
    const darkest = options.darkest ?? 0;
    const holdDefault = options.holdback ?? 0.6;
    const inset = options.inset ?? 16;
    const notes = [];
    const table = new Map((options.swatches ?? []).map((s) => [s.id, s.a]));
    const swatches = {};
    const inksOf = (a) => Object.fromEntries(a.flatMap((v, i) => v > 0 ? [[String(i), v]] : []));
    const darkAmounts = (level) => {
      const a = [0, 0, 0, 0, 0, 0].slice(0, Math.max(4, darkest + 1));
      a[darkest] = level;
      return a;
    };
    const amountsOf = (id, path) => {
      if (id === "dark" || id === "darkh") {
        notes.push({ path, message: `"${id}" follows the darkest drum; converted for drum ${darkest}` });
        return darkAmounts(id === "dark" ? 1 : 0.4);
      }
      return table.get(id ?? "") ?? table.get("2") ?? [0, 1, 0, 0];
    };
    const useSwatch = (id, a) => {
      if (a.every((v) => !(v > 0))) return "paper";
      swatches[id] ??= { inks: inksOf(a) };
      return id;
    };
    function convert(o, path) {
      const t = { rect: "rect", ellipse: "ellipse", tri: "triangle", text: "text", line: "line", pen: "line" }[
        /** @type {string} */
        o.t
      ];
      if (!t) {
        notes.push({ path, message: `"${o.t}" isn't artwork; left out` });
        return null;
      }
      const out = { type: t };
      if (t === "line") {
        out.points = [...o.pts];
        out.weight = o.wt ?? 1;
        if (o.head) out.arrow = "end";
      } else {
        Object.assign(out, { x: o.x, y: o.y, w: o.w, h: o.h });
        if (o.rot) out.rotate = o.rot;
        if (t === "rect" && o.r) out.corner = o.r;
        if (o.st) out.stroke = o.st;
        if (t === "triangle" && o.fy) out.points = [o.x, o.y, o.x + o.w, o.y, o.x + o.w / 2, o.y + o.h];
      }
      if (o.fx || o.fy) {
        if (t !== "triangle")
          notes.push({ path, message: "mirroring (fx / fy) isn't in the schema; left out" });
      }
      if (o.noClip) notes.push({ path, message: "noClip is the app's (place it unclipped); left out" });
      if (o.name) out.name = o.name;
      if (o.lock) out.locked = true;
      const a = o.ink ?? amountsOf(o.sw, `${path}.sw`);
      const paper = a.every((v) => !(v > 0));
      const fill = o.fill;
      const gradient = fill && (fill.style === "linear" || fill.style === "radial");
      const pat = fill && PATTERN_NAMES[
        /** @type {keyof typeof PATTERN_NAMES} */
        fill.style
      ];
      if (gradient && !paper) {
        const g = fill.style === "radial" ? { radial: true } : { angle: fill.angle ?? 90 };
        out.inks = Object.fromEntries(
          a.flatMap(
            (v, i) => v > 0 ? [[String(i), { from: v * (fill.from ?? 1), to: v * (fill.to ?? 1), ...g }]] : []
          )
        );
      } else if (o.ink) {
        out[paper ? "swatch" : "inks"] = paper ? "paper" : inksOf(a);
      } else {
        out.swatch = useSwatch(o.sw, a);
      }
      if (pat) {
        const p2 = { kind: pat, angle: fill.angle ?? 45, spacing: fill.sp ?? 8, weight: fill.wt ?? 0.4 };
        p2.strands = fill.from ?? 1;
        p2.gaps = fill.to ?? 0;
        if (fill.at && fill.at !== "c") p2.origin = ORIGINS[
          /** @type {keyof typeof ORIGINS} */
          fill.at
        ];
        out.pattern = p2;
      } else if (fill && !gradient) {
        notes.push({ path: `${path}.fill`, message: `unknown fill "${fill.style}"; left out` });
      }
      if (o.mode && o.mode !== "normal") out.mode = o.mode;
      if (o.ko) out.knockout = true;
      if (o.trap) out.overlap = o.trap * mm;
      const rich = a[darkest] >= 0.8 && a.some((v, i) => i !== darkest && v > 0);
      if (rich && t !== "line") out.holdback = (o.hold ?? holdDefault) * mm;
      if (t === "text") {
        out.text = o.text ?? "";
        if (o.font) out.font = o.font;
        out.weight = o.weight ?? (o.bold ? 700 : 500);
        if (o.italic) out.italic = true;
        out.size = o.size ?? 16;
        if (o.align && o.align !== "left") out.align = o.align;
        if (o.valign === "middle") out.verticalAlign = "middle";
        if (o.caps) out.caps = true;
        if (o.tracking) out.tracking = o.tracking;
        if (o.leading && o.leading !== 1.25) out.leading = o.leading;
        if ((o.stretchX ?? 1) !== 1 || (o.stretchY ?? 1) !== 1)
          out.stretch = [o.stretchX ?? 1, o.stretchY ?? 1];
        out.inset = inset;
        if (o.outline > 0) {
          const ol = { width: o.outline };
          if (o.outlineSw) ol.swatch = useSwatch(o.outlineSw, amountsOf(o.outlineSw, `${path}.outlineSw`));
          if (o.outlineOnly) ol.only = true;
          out.outline = ol;
        }
      }
      return out;
    }
    const objects = card.objects ?? [];
    const masks = /* @__PURE__ */ new Map();
    const lowest = /* @__PURE__ */ new Map();
    objects.forEach((o, i) => {
      if (!(o.mask && o.g && (o.t === "rect" || o.t === "ellipse"))) return;
      const l = masks.get(o.g) ?? [];
      if (l.length >= 64) return;
      const m = { type: o.t, x: o.x, y: o.y, w: o.w, h: o.h };
      if (o.r && o.t === "rect") m.corner = o.r;
      if (o.rot) m.rotate = o.rot;
      l.push(m);
      masks.set(o.g, l);
      if (!lowest.has(o.g)) lowest.set(o.g, i);
    });
    const items = [];
    let run = null;
    objects.forEach((o, i) => {
      const path = `objects[${i}]`;
      const isMask = o.mask && o.g && masks.get(o.g)?.length && (o.t === "rect" || o.t === "ellipse");
      if (isMask) return;
      const conv = convert(o, path);
      if (!conv) return;
      if (!o.g) {
        run = null;
        items.push(conv);
        return;
      }
      const clipped = masks.has(o.g) && i > /** @type {number} */
      lowest.get(o.g);
      if (!run || run.g !== o.g || run.clipped !== clipped) {
        const group = { type: "group", items: [] };
        if (o.gname) group.name = o.gname;
        if (clipped) group.mask = masks.get(o.g);
        run = { g: o.g, clipped, group };
        items.push(group);
      }
      run.group.items.push(conv);
    });
    const f = card.frame ?? { w: 360, h: 360 };
    const frame = { type: "frame", w: f.w, h: f.h };
    if (f.r) frame.corner = f.r;
    if (!f.noBorder) frame.border = { width: f.bw || 1, swatch: useSwatch("dark", darkAmounts(1)) };
    if (f.clip === false) frame.clip = false;
    frame.items = items;
    const artwork2 = { schema: SCHEMA, version: VERSION, units: "px" };
    if (card.name) artwork2.name = card.name;
    if (Object.keys(swatches).length) artwork2.swatches = swatches;
    artwork2.items = [frame];
    return { artwork: artwork2, notes };
  }

  // src/index.js
  function create(press, options) {
    return new Art(press, options);
  }
  var artwork = Object.assign(create, {
    parse,
    fromPrototype,
    SCHEMA,
    VERSION,
    LIMITS,
    DEFAULTS,
    PATTERNS
  });
  return __toCommonJS(index_exports);
})();
(globalThis.riso ??= {}).artwork = __risoArtwork.artwork;
