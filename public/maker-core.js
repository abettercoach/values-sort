"use strict";
// The card maker's editing session (#29), without any screen: a working copy of one card, what's
// selected, undo and redo, and the geometry of picking, moving, resizing and turning shapes. All in
// card units (a card is 360 across). Field names stay in card-model.js. The tests run this in a vm.

(function (root) {
  const M = root.CardModel;
  const D2R = Math.PI / 180;
  const MIN = 6; // the smallest a shape gets, in card units
  const HISTORY = 100;

  const rot = (x, y, deg) => { const a = deg * D2R, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
  /** A point in an object's own frame: from its center, unturned. */
  function local(o, x, y) { const b = M.box(o), cx = b.x + b.w / 2, cy = b.y + b.h / 2; return rot(x - cx, y - cy, -b.rot); }

  /** Is (x, y) on the object? Text and rectangles by their box, ellipses and triangles by their shape. */
  function contains(o, x, y) {
    const b = M.box(o), [lx, ly] = local(o, x, y), hw = b.w / 2, hh = b.h / 2;
    if (Math.abs(lx) > hw || Math.abs(ly) > hh) return false;
    if (o.t === "ellipse") return (lx / hw) ** 2 + (ly / hh) ** 2 <= 1;
    if (o.t === "tri") {
      // Point up (or down when flipped): the sides run from the apex to the base corners.
      const v = o.fy ? -ly : ly, t = (v + hh) / (2 * hh); // 0 at the apex, 1 at the base
      return Math.abs(lx) <= hw * t;
    }
    return true;
  }

  // Handles: corners and sides by name, and "turn" above the top.
  const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
  const TURN_GAP = 36; // card units above the top edge

  /** Where an object's handles are, in card units. */
  function handles(o) {
    const b = M.box(o), cx = b.x + b.w / 2, cy = b.y + b.h / 2, out = {};
    for (const [k, [sx, sy]] of Object.entries(HANDLES)) { const [x, y] = rot(sx * b.w / 2, sy * b.h / 2, b.rot); out[k] = [cx + x, cy + y]; }
    const [tx, ty] = rot(0, -b.h / 2 - TURN_GAP, b.rot);
    out.turn = [cx + tx, cy + ty];
    return out;
  }

  /** The box after dragging handle h to (x, y), from the box at the start of the drag. */
  function resized(b0, h, x, y, keepRatio = false) {
    const [sx, sy] = HANDLES[h], cx = b0.x + b0.w / 2, cy = b0.y + b0.h / 2;
    let [lx, ly] = rot(x - cx, y - cy, -b0.rot);
    // The opposite side stays put.
    const ax = -sx * b0.w / 2, ay = -sy * b0.h / 2;
    let w = sx ? Math.max(MIN, sx * (lx - ax)) : b0.w, h2 = sy ? Math.max(MIN, sy * (ly - ay)) : b0.h;
    if (keepRatio && sx && sy) { const k = Math.max(w / b0.w, h2 / b0.h); w = b0.w * k; h2 = b0.h * k; }
    const ncx = sx ? ax + sx * w / 2 : 0, ncy = sy ? ay + sy * h2 / 2 : 0;
    const [dx, dy] = rot(ncx, ncy, b0.rot);
    return { x: cx + dx - w / 2, y: cy + dy - h2 / 2, w, h: h2, rot: b0.rot };
  }
  /** The angle for the turn handle at (x, y); snaps to 15° steps when asked. */
  function turned(b0, x, y, snap = false) {
    const cx = b0.x + b0.w / 2, cy = b0.y + b0.h / 2;
    let a = Math.atan2(y - cy, x - cx) / D2R + 90;
    if (snap) a = Math.round(a / 15) * 15;
    return { ...b0, rot: a };
  }

  /**
   * An editing session on one card. `onChange` runs after every change (to reprint the card).
   * Changes that come in a stream (a slider, a drag) pass the same `merge` key and undo as one.
   */
  function Session(original, onChange = () => {}) {
    const start = M.clone(original);
    let card = M.clone(original), sel = -1, past = [], future = [], lastMerge = null, gesture = null;

    const snapshot = () => ({ card: M.clone(card), sel });
    function change(fn, merge = null) {
      if (!(merge && merge === lastMerge)) { past.push(snapshot()); if (past.length > HISTORY) past.shift(); }
      lastMerge = merge; future = [];
      fn(card);
      onChange();
    }
    const restore = (s) => { card = s.card; sel = s.sel; lastMerge = null; onChange(); };

    const api = {
      get card() { return card; },
      get selected() { return sel; },
      get object() { return card.objects[sel] || null; },
      changed: () => !M.same(card, start),
      result: () => M.clone(card),

      select(i) { sel = i >= 0 && i < card.objects.length ? i : -1; lastMerge = null; onChange(); },
      /** The topmost shape at (x, y) on the card, or −1. Masks don't print, so they aren't picked. */
      hit(x, y) {
        if (x < 0 || y < 0 || x > M.CARD || y > M.CARD) return -1;
        for (let i = card.objects.length - 1; i >= 0; i--) { const o = card.objects[i]; if (!M.isMask(o) && contains(o, x, y)) return i; }
        return -1;
      },
      handles: () => (api.object ? handles(api.object) : null),
      /** Which handle of the selected shape is within r of (x, y). */
      handleAt(x, y, r) {
        const hs = api.handles();
        if (!hs) return null;
        for (const [k, [hx, hy]] of Object.entries(hs)) if (Math.hypot(x - hx, y - hy) <= r) return k;
        return null;
      },

      add(kind, b) {
        if (!M.canAdd(card)) return -1;
        let i = -1;
        change((c) => { i = M.add(c, M.newShape(kind, b)); });
        sel = i; onChange();
        return i;
      },
      remove() { if (sel < 0) return; change((c) => M.remove(c, sel)); sel = -1; onChange(); },
      restack(d) { if (sel < 0) return; let j = sel; change((c) => { j = M.restack(c, sel, d); }); sel = j; onChange(); },
      /** Changes the selected shape: fn(object). */
      edit(fn, merge = null) { if (sel < 0) return; change((c) => fn(c.objects[sel]), merge && sel + ":" + merge); },

      // Gestures on the selected shape: begin at a point, follow the pointer, end.
      begin(what, x, y) { if (sel < 0) return; gesture = { what, x, y, b0: M.box(card.objects[sel]), id: Math.random() }; },
      follow(x, y, opts = {}) {
        const g = gesture;
        if (!g) return;
        let b;
        if (g.what === "move") b = { ...g.b0, x: g.b0.x + x - g.x, y: g.b0.y + y - g.y };
        else if (g.what === "turn") b = turned(g.b0, x, y, opts.snap);
        else b = resized(g.b0, g.what, x, y, opts.keepRatio);
        api.edit((o) => M.setBox(o, b), "gesture" + g.id);
      },
      end() { gesture = null; lastMerge = null; },

      canUndo: () => past.length > 0,
      canRedo: () => future.length > 0,
      undo() { if (!past.length) return; future.push(snapshot()); restore(past.pop()); },
      redo() { if (!future.length) return; past.push(snapshot()); restore(future.pop()); },
    };
    return api;
  }

  root.MakerCore = { Session, contains, handles, resized, turned, HANDLES, MIN };
})(typeof window !== "undefined" ? window : globalThis);
