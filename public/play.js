"use strict";
(() => {
// Values Sort: a card sort several people play at once on one board, printed by the Riso Room's
// press. Each player sorts their own deck; everyone sees everyone's cards and cursors, each in
// that player's own riso ink. Runs inside the room (PRESET "play"): the room draws, this file
// decides what's on the board and handles the pointer.

const PALETTE = [
  ["Fluorescent Pink", "#ff48b0"], ["Blue", "#0078bf"], ["Orange", "#ff6c2f"], ["Green", "#00a95c"],
  ["Teal", "#00838a"], ["Purple", "#765ba7"], ["Scarlet", "#f65058"], ["Sunflower", "#ffb511"],
  ["Cornflower", "#62a8e5"], ["Fluorescent Green", "#44d62c"], ["Violet", "#9d7ad2"], ["Turquoise", "#00aa93"],
];
const CARD = 360; // a card's side in board units
const BLEED = 7; // paper past the printed edge, in board units
// The board's first zoom: a card put down shows about three quarters the size of the deck's top card in
// the corner (owner's call, Dec 2026), whatever the window's size.
const startZoom = () => (0.75 * 344 * screenUnit()) / CARD;
// The public-room notice, from the first landing (not shown yet: the landing's notice is still to come;
// AGENTS.md rule 1 says the landing must say the room is public before anyone plays).
const PUBLIC_NOTICE = "You have company.\n\nOther people are sorting their own decks on this same board. You see their cursors and their cards, each in their own ink.\n\nYou can't move their cards, and they can't move yours.";
const REFLECTION = "Look at the cards you marked.\n\nWhat do they have in common? Which one would you act on this week?";
// The deck this board is for: /play/<deck id>; any other address is the default deck's board.
const DECK_ID = /^\/play\/([a-z0-9][a-z0-9-]{0,39})$/.exec(location.pathname)?.[1] ?? "default";
// "play this deck" from the maker, for a deck kept in this browser: /play/default?try=<its local id>.
// It's read from the maker's storage and played alone: never in the room, so nobody else sees it.
const TRY = new URLSearchParams(location.search).get("try");
// Your sort is kept per deck, in this browser (the default deck's under the key it always had).
// A deck edited together, opened from its editors' board link (/play/<id>#edit/<key>): a card turned over
// has "edit card", to its card in the maker. PROTOTYPE, with editing together (server/edit.js). The key
// is in the address's fragment, so it never reaches the server in a request.
const EDIT_KEY = !TRY && DECK_ID !== "default" ? /^#edit\/([A-Za-z0-9_-]{20,})$/.exec(location.hash)?.[1] ?? null : null;
const STORE_KEY = TRY ? "values-sort-1:try:" + TRY : DECK_ID === "default" ? "values-sort-1" : "values-sort-1:" + DECK_ID;

const G2 = {
  deck: null, // the cards you're dealt: { name, objects } in card units (drawn as artwork: the deck file's values, objects empty)
  scene: null, // landing page, pile, help button, end card, from the sketches
  me: { color: null, order: [], placed: {}, savedAt: 0 },
  ws: null, sentCards: "", moveAt: 0, moveTimer: null, // the shared room (server/room.js)
  others: new Map(), // peer id -> { color, cards: [[i,x,y,rot,hl]], drag, cur }
  stack: [], // card instances on the board, bottom to top
  boil: "off", // "off" | "subtle" | "full" (see BOIL)
  touches: new Map(), // touch pointer id -> [x, y] on screen, for pinch-zoom
  primary: null, // the touch that started the gesture: only it drags a card or pans
  inst: new Map(), // key -> card instance on the board
  hud: [], // landing page, pile, help button and end card, rebuilt as the view changes
  ins: null, // the instruction pile on the landing: [{ j, x, y, rot, home }] in the landing's units, bottom to top
  insW: 0, insHome: [0, 0], // its cards' size and its home, in the landing's units
  lcam: null, // the landing's own camera: { x, y, z, z0 } (z0: where it started)
  tipAt: null, // where the open tip's card was put when it opened: { tip, lx, ly, turn }, from its card's centre (tipSpot)
  pins: new Map(), // tips kept on the landing (clicked): tip → its card in G2.ins
  ilink: null, // the link under the pointer on the landing: { c, link, lx, ly }
  linkArm: null, // a link elsewhere clicked once: the next click opens it
  muted: null, // a tip just taken off the landing: it doesn't open again until the pointer leaves its phrase
  itip: null, // the open tip on the landing: { c, tip, lx, ly } (where on its card it was opened, card units)
  lit: new Set(), // card instances put down during the landing: at full ink while the black is still thinning
  flipped: new Set(), // your cards turned over to their word and definition (only you see them so; not saved)
  flips: new Map(), // card → when it started turning over (several at once: the selection turned together)
  lift: { i: null, v: 0, at: 0 }, // the corner shown, and how far it's lifted (0 to 1), easing to cornerCard()
  hoverCard: null, tapCard: null, // your card under the mouse; your card last tapped (touch): its corner lifts
  turns: new Map(), // value index -> { from, at }: cards easing into their turn after being put down
  deckUp: 0, deckUpTo: 0, // how far the deck has risen out of the corner on the landing (0 peeking, 1 up)
  endUp: 1, endOver: false, // the end card, once the pile is empty: how far it's out of its corner (0 tucked), and whether the pointer is on it
  metaShown: new Set(), metaGone: new Set(), metaFade: new Map(), // meta instructions whose moment to show has come, or has passed, and how far each is faded (0 shown, 1 gone)
  note: { out: 0, outTo: 0, j: -1, c: null, glide: null }, // the notice card, top right (noticeDock): how far it's pulled out, its index in AB.ins, its place in the pile once taken
  intro: 1, introTo: 1, introOnce: true,
  drag: null,
  layoutKey: "",
  saveTimer: 0,
};

// ---- small helpers ------------------------------------------------------------------------------

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const easeOut = (t) => 1 - (1 - t) ** 3;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/** The deck's cards in the order they're dealt: as listed, if the deck says so ("deal": "order"), else shuffled. */
const inOrder = () => AB.deckFile?.deal === "order";
const dealOrder = (a) => (inOrder() ? a.slice().sort((x, y) => x - y) : shuffle(a));
/** A card going back into the deck: an in-order deck takes it back in its own place; otherwise around the middle. */
function backInto(left, j, k) {
  if (!inOrder()) { left.splice(k, 0, j); return k; }
  const at = left.findIndex((x) => x > j), to = at < 0 ? left.length : at;
  left.splice(to, 0, j); return to;
}
function rotPt(x, y, cx, cy, deg) {
  if (!deg) return [x, y];
  const a = deg * D2R, c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy;
  return [cx + dx * c - dy * s, cy + dx * s + dy * c];
}
/** A drawing scaled by k and moved by (ox, oy), then turned by rot degrees about (cx, cy). */
function placeObj(src, k, ox, oy, rot = 0, cx = 0, cy = 0) {
  const o = JSON.parse(JSON.stringify(src));
  o.x = ox + src.x * k; o.y = oy + src.y * k; o.w = src.w * k; o.h = src.h * k;
  // Text keeps a fixed inner padding (PAD) at every size: scale what's inside it, so lines break the same.
  if (o.t === "text" || o.t === "note") { o.x = ox + (src.x + PAD) * k - PAD; o.y = oy + (src.y + PAD) * k - PAD; o.w = (src.w - 2 * PAD) * k + 2 * PAD; o.h = (src.h - 2 * PAD) * k + 2 * PAD; }
  for (const f of ["size", "st", "r", "tracking", "outline", "wt", "trap"]) if (typeof o[f] === "number" && !(f === "wt" && o.t !== "pen" && o.t !== "line")) o[f] *= k;
  if (o.fill && typeof o.fill.sp === "number") o.fill.sp *= k;
  if (o.pts) o.pts = o.pts.map((v, i) => (i % 2 ? oy : ox) + v * k);
  if (rot) {
    if (o.pts) for (let i = 0; i < o.pts.length; i += 2) [o.pts[i], o.pts[i + 1]] = rotPt(o.pts[i], o.pts[i + 1], cx, cy, rot);
    else { const [nx, ny] = rotPt(o.x + o.w / 2, o.y + o.h / 2, cx, cy, rot); o.x = nx - o.w / 2; o.y = ny - o.h / 2; o.rot = (o.rot || 0) + rot; }
  }
  return o;
}
/** Overwrites a board object with freshly placed values, keeping its id (and so its cached type). */
function refresh(target, fresh) {
  for (const k of Object.keys(target)) if (k !== "id" && k !== "in" && k !== "g" && !(k in fresh)) delete target[k];
  Object.assign(target, fresh); target._bb = null; bound(target);
}
const recipeOf = (o) => (o.ink ? o.ink.slice() : swatchAmounts(o.sw || "a").slice());

// ---- cards on the board ---------------------------------------------------------------------------

/** One card on the board: a clipping frame (its corners rounded, turned with the card), the design,
 *  and its printed edge. Placed by its top-left corner (x, y) in board units, k times its size. */
function cardInstance(key, i) {
  const tpl = G2.deck[i], gmap = new Map();
  const frame = make({ t: "frame", x: 0, y: 0, w: CARD, h: CARD, clip: true, noBorder: true, noLabel: true, text: "" });
  const objs = tpl.objects.map((src) => {
    const o = make(JSON.parse(JSON.stringify(src)));
    o.in = frame.id;
    if (src.g) { if (!gmap.has(src.g)) gmap.set(src.g, S.nextGroup++); o.g = gmap.get(src.g); }
    return o;
  });
  const edge = make({ t: "rect", x: 0, y: 0, w: CARD, h: CARD, st: 2.5, r: 8, sw: "a", in: frame.id });
  // The card's stock: solid paper a little wider than its printed edge, so cards under it don't show through.
  const back = make({ t: "rect", x: 0, y: 0, w: CARD, h: CARD, r: 8, sw: "paper", noClip: true });
  const c = { key, i, frame, back, objs, edge, all: [back, frame, ...objs, edge], at: null };
  if (ART) for (const o of c.all) AB.owner.set(o, c);
  return c;
}
function placeCard(c, x, y, k = 1, rot = 0) {
  const at = `${x.toFixed(2)},${y.toFixed(2)},${k.toFixed(4)},${rot.toFixed(2)}`;
  if (c.at === at) return;
  c.at = at;
  const s = CARD * k, cx = x + s / 2, cy = y + s / 2, tpl = G2.deck[c.i];
  const cr = cardCorner(c.i);
  refresh(c.frame, { t: "frame", x, y, w: s, h: s, clip: true, noBorder: true, noLabel: true, text: "", r: cr * k, rot: rot || undefined });
  const m = BLEED * k;
  refresh(c.back, { t: "rect", x: x - m, y: y - m, w: s + 2 * m, h: s + 2 * m, r: (cr + BLEED) * k, rot: rot || undefined, sw: "paper", noClip: true });
  tpl.objects.forEach((src, j) => { const o = placeObj(src, k, x, y, rot, cx, cy); if (c.objs[j].g) o.g = c.objs[j].g; refresh(c.objs[j], o); });
  refresh(c.edge, placeObj({ t: "rect", x: 0, y: 0, w: CARD, h: CARD, st: 2.5, r: cr, sw: "a" }, k, x, y, rot, cx, cy));
  c.box = { cx, cy, s, rot };
}
function instance(key, i) {
  let c = G2.inst.get(key);
  if (!c || c.i !== i) { c = cardInstance(key, i); G2.inst.set(key, c); }
  return c;
}

// ---- the view: what's on the board, in drawing order ---------------------------------------------

function screenUnit() { return Math.max(0.55, Math.min(1.25, Math.min(W / 1440, H / 900))); }
const sw2w = (sx, sy) => toWorld(sx, sy);
/** A drawing from the 1440 × 900 sketches, pinned to the screen: anchored at (ax, ay) in screen px,
 *  its own coordinates relative to (rx, ry) in the sketch. */
function pinned(src, u, ax, ay, rx = 0, ry = 0, rot = 0, pcx = 0, pcy = 0) {
  const z = S.cam.z, [wx, wy] = sw2w(ax, ay), k = u / z;
  const o = placeObj({ ...src, x: src.x - rx, y: src.y - ry, pts: src.pts?.map((v, i) => v - (i % 2 ? ry : rx)) }, k, wx, wy, rot, ...sw2w(pcx, pcy));
  o.noClip = true;
  return o;
}

const remaining = () => G2.me.order.filter((i) => !(i in G2.me.placed) && !(G2.drag?.fromPile && G2.drag.i === i) && G2.fly?.i !== i);
/** The end card (the pile empty) sits tucked in its corner, its first two lines showing; it comes out
 *  while the pointer is on it (a tap, on a touch screen), a spread waits on it, or a card goes back onto it. */
const pileEmpty = () => !remaining().length;
const endUpTo = () => (!ART || G2.endOver || G2.spread?.waiting || deckFan().e > 0.01 ? 1 : 0);
function pileGeom() {
  const u = screenUnit(), s = 344 * u;
  // On the landing the deck peeks up from the corner; hovering it, or leaving the landing, brings it up.
  const up = !ART ? 1 : pileEmpty() ? G2.endUp : Math.max(G2.deckUp, 1 - G2.intro);
  return { u, cx: W - 180 * u, cy: H - 178 * u + (1 - up) * s * 0.62 - 0.04 * s * deckFan().e, s, rot: -12.2 };
}
/** Which link of the end card is under a screen point. */
function endLinkAt(sx, sy) {
  const g = G2.endGeom; if (!g || G2.top) return null;
  const [wx, wy] = toWorld(sx, sy), [lx, ly] = rotPt(wx, wy, g.cx, g.cy, -g.rot), k = g.s / CARD;
  const cx = (lx - (g.cx - g.s / 2)) / k, cy = (ly - (g.cy - g.s / 2)) / k;
  return g.links.find((l) => cx >= l.x0 && cx <= l.x1 && cy >= l.y0 && cy <= l.y1)?.link || null;
}
/** The reflection's height in sketch units, from its text. */
function reflectH() { return layoutText(REFLECTION, 30, 520 - 44 - 2 * PAD, textStyle({ font: "Fraunces" })).length * 30 * 1.2 * 1.25 + 60; }
function finish(on) {
  G2.finish = on;
  if (on) {
    // Fly to the cards you marked, or all of yours if you marked none.
    const ids = Object.entries(G2.me.placed).filter(([, p]) => p.hl).map(([i]) => i);
    const show = (ids.length ? ids : Object.keys(G2.me.placed)).map((i) => G2.inst.get("me:" + i)?.frame).filter(Boolean);
    if (show.length) {
      // Frame them beside the reflection, clear of the end card.
      const u = screenUnit(), b = selBounds(show), r = { x0: 600 * u, y0: 40 * u, x1: W - 40 * u, y1: H - 300 * u };
      const z = Math.min(1.2, (r.x1 - r.x0) / (b.w + 80), (r.y1 - r.y0) / (b.h + 80));
      flyTo({ z, x: b.x + b.w / 2 - (r.x0 + r.x1) / 2 / z, y: b.y + b.h / 2 - (r.y0 + r.y1) / 2 / z });
    }
    showIntro(false);
  }
  assemble();
}
function startOver() {
  G2.confirmReset = false; G2.finish = false;
  G2.me.placed = {}; G2.me.memos = []; G2.edit = null; G2.me.order = dealOrder(G2.deck.map((_, i) => i));
  save(); share(); showIntro(true);
  { const z = startZoom(); S.cam = { z, x: -W / 2 / z, y: -H / 2 / z }; } cameraMoved();
}
const CORNER_K = 1.2; // the help button and the notes pile, bigger than first drawn, for reading
function helpGeom() { const u = screenUnit(), r = 40 * CORNER_K * u; return { u, cx: 14 * u + r, cy: H - 32 * u - r, r }; }

/** Rebuilds the pinned parts (landing page, pile, help button, end card) for the current view. */
function layoutHUD() {
  const u = screenUnit(), z = S.cam.z, a = ease(G2.intro), sc = G2.scene, out = [];
  const keep = (key, o) => { let t = G2.hudObjs.get(key); if (!t) { t = make(o); G2.hudObjs.set(key, t); } else refresh(t, o); out.push(t); return t; };
  // The pile, bottom right: the cards under the top one, a paper cut with a gap, then the top card.
  const left = remaining();
  if (!left.length !== !!G2.wasEmpty) { // the pile just ran out (it tucks away from where it was), or has cards again
    if (!left.length) { G2.endUp = ART ? Math.max(G2.deckUp, 1 - G2.intro) : 1; G2.endOver = false; }
    G2.wasEmpty = !left.length;
  }
  if (!left.length && G2.endUp !== endUpTo()) animate();
  const p = pileGeom();
  const pileSrc = sc.pile.slice(0, 4); // stipple, lines, wood, crosshatch, from the sketch
  const under = Math.min(4, Math.max(0, left.length - 1));
  const pc = [1088 + 172, 550 + 172]; // the sketch's pile centre
  // Opening for a card coming back: the layers above the gap lift and fan, the ones below spread a little.
  const L = under + (left.length ? 1 : 0), F = deckFan(), above = F.above(left.length, L);
  const shift = (idx) => { // idx: 0 the bottom layer, L - 1 the top card
    const fromTop = L - 1 - idx;
    const tilt = F.tilts[fromTop] || 0;
    if (fromTop < above) { const f = 1 - 0.25 * fromTop; return { dx: F.dx * f, dy: F.dy * f - 0.1 * p.s * F.e, drot: tilt * F.e }; }
    return { dx: F.dx * 0.12, dy: F.dy * 0.12 + 0.015 * p.s * F.e, drot: tilt * 0.35 * F.e };
  };
  pileSrc.slice(0, under).forEach((src, j) => { const o = pinned(src, u, p.cx, p.cy, pc[0], pc[1]), m = shift(j); o.x += m.dx / z; o.y += m.dy / z; o.rot = (o.rot || 0) + m.drot; keep("under" + j, o); });
  if (left.length) {
    // The top card knocks out the pile under it with a negative trap: a ring of bare paper.
    const m = shift(L - 1), s = p.s / z, [cx0, cy0] = sw2w(p.cx, p.cy), cx = cx0 + m.dx / z, cy = cy0 + m.dy / z, rot = p.rot + m.drot;
    keep("cut", { t: "rect", x: cx - s / 2, y: cy - s / 2, w: s, h: s, r: cardCorner(left[0]) * s / CARD, rot, sw: "paper", trap: (-0.7 * startZoom()) / z, noClip: true }); // the ring as wide on screen at any zoom (as at the start)
    G2.top = { i: left[0], cx, cy, k: s / CARD, rot };
  } else {
    G2.top = null;
    // That's all the cards.
    const s = p.s / z, [cx, cy] = sw2w(p.cx, p.cy), e = sc.end;
    keep("endCut", { t: "rect", x: cx - s / 2, y: cy - s / 2, w: s, h: s, r: 8 * s / CARD, rot: e.rot, sw: "paper", trap: (-0.7 * startZoom()) / z, noClip: true }); // the ring as wide on screen at any zoom (as at the start)
    keep("endEdge", { t: "rect", x: cx - s / 2, y: cy - s / 2, w: s, h: s, r: 8 * s / CARD, rot: e.rot, st: 2.5 * s / CARD, sw: "a", noClip: true });
    const k = s / CARD;
    // Lines in the card's own units (360 across), turned with it; two of them are links. A spread waiting to
    // be kept shows its two choices here instead; kept, they fade out as the end card's lines fade in.
    const sa = spreadWordsK(), inked = (a) => (r) => r.map((v) => Math.round(v * a * 1000) / 1000);
    // (Each line keeps its own key: the spread's two never take over the end card's.)
    const lines = sa >= 1 ? [] : [[i18n.t("endAll"), 36], [i18n.t("endDone"), 150], [i18n.t("endFinish"), 188, "finish"], [G2.confirmReset ? i18n.t("endResetSure") : i18n.t("endOr") + i18n.t("endReset") + ".", 226, "reset"]].map(([text, y, link = null], j) => [text, y, link, 1 - sa, "end" + j]);
    if (sa > 0) lines.push([i18n.t("spreadKeep"), 150, "keep", sa, "spread0"], [i18n.t("spreadBack"), 188, "putBack", sa, "spread1"]);
    const st = textStyle({ font: e.font, size: e.size }), x0 = 36, links = [];
    lines.forEach(([text, y, link, a, id]) => {
      const ink = inked(a);
      keep(id + "Line", placeObj({ t: "text", x: x0 - PAD, y: y - PAD, w: 330, h: 10, text, size: e.size, font: e.font, sw: "a", ink: ink(recipe({ sw: "a" })), noClip: true }, k, cx - s / 2, cy - s / 2, e.rot, cx, cy));
      if (!link) return;
      const before = link === "reset" && !G2.confirmReset ? i18n.t("endOr") : "", from = layoutText(before, e.size, 999, st)[0]?.w || 0;
      const w = layoutText(text, e.size, 999, st)[0].w - from - (link === "reset" ? layoutText(".", e.size, 999, st)[0].w : 0);
      keep(id + "Link", placeObj({ t: "line", pts: [x0 + from, y + 32, x0 + from + w, y + 32], x: 0, y: 0, w: 1, h: 1, wt: 1.5, sw: "a", ink: ink([0, 0.6, 0, 0]), noClip: true }, k, cx - s / 2, cy - s / 2, e.rot, cx, cy));
      if (a > 0.5) links.push({ link, x0: x0 + from - 6, x1: x0 + from + w + 6, y0: y - 6, y1: y + 38 });
    });
    G2.endGeom = { cx, cy, s, rot: e.rot, links };
  }
  // Finishing: a reflection, pinned top left, over the cards you marked.
  if (G2.finish) {
    const [bx, by] = sw2w(40 * u, 40 * u), k = u / z, w = 520, h = reflectH();
    keep("refEdge", { t: "rect", x: bx, y: by, w: w * k, h: h * k, sw: "2h", ink: [0, 0.85, 0.85, 0.65], noClip: true });
    keep("refPaper", { t: "rect", x: bx + 4 * k, y: by + 3.5 * k, w: (w - 8) * k, h: (h - 7) * k, sw: "paper", ink: [0, 0, 0, 0], ko: true, trap: 0.65, noClip: true });
    keep("refText", placeObj({ t: "text", x: 22, y: 26, w: w - 44, h: 10, text: REFLECTION, size: 30, font: "Fraunces", sw: "a", leading: 1.2 }, k, bx, by));
  }
  G2.hud = out; G2.hudSet = new Set(out);
}
G2.hudObjs = new Map();
// The print's screen and texture are the board's: they pan and zoom with it, and coarsen to a wider
// ruling as you zoom out (trying again, Dec 2026). ?dots=screen keeps them still on the screen as the
// cards slide under them (the earlier call).
const DOTS_ON_SCREEN = new URLSearchParams(location.search).get("dots") === "screen";
// With the side build (?engine=runs): each card and note printed on its own sheet, so its dots travel,
// turn and scale with it (runs.5 and later: within the GPU's texture units on a five-drum press).
const OWN_DOTS = window.RISO_RUNS;
pinScreen = DOTS_ON_SCREEN;
/** Where a card or note of `size` board units, centred at board (cx, cy) and drawn k times its size, is
 *  placed: on the sheet, at its board place (the press applies the view, so a pan moves nothing), or
 *  with ?dots=screen in screen pixels. */
function boardAt(cx, cy, size, k, rotate, onScreen = DOTS_ON_SCREEN) {
  if (!onScreen) return { x: (cx + ORIGIN - (size / 2) * k) / MM, y: (cy + ORIGIN - (size / 2) * k) / MM, scale: k, rotate, sheet: true }; // the press's units (mm), as its view
  const z = S.cam.z;
  return { x: (cx - S.cam.x) * z - (size / 2) * k * z, y: (cy - S.cam.y) * z - (size / 2) * k * z, scale: k * z, rotate };
}

/** Puts the board's objects in drawing order: the others' cards, yours, the one being dragged,
 *  then everything pinned to the screen. */
function assemble() {
  const list = [], stack = []; // stack: the board's cards, bottom to top (outlines are hidden under higher cards)
  for (const [peer, o] of G2.others) {
    const gs = (i) => (o.group?.cards.has(i) ? o.group.d : [0, 0]); // a selection they're dragging comes along
    for (const [i, x, y, rot] of o.cards || []) if (!(o.drag && o.drag[0] === i)) { const c = instance(peer + ":" + i, i), [gx, gy] = gs(i); placeCard(c, x + gx, y + gy, 1, rot); list.push(...c.all); stack.push(c); }
    if (o.drag) { const [i, x, y, k, rot] = o.drag; const c = instance(peer + ":" + i, i); placeCard(c, x, y, k, rot); list.push(...c.all); stack.push(c); }
  }
  const mine = Object.entries(G2.me.placed).sort((a, b) => (a[1].z || 0) - (b[1].z || 0));
  for (const [i, pl] of mine) {
    if (G2.drag?.i === Number(i)) continue;
    const c = instance("me:" + i, Number(i));
    const gl = G2.glides.get(Number(i));
    if (gl) { // gliding to its place: spread out, or put back
      const t = easeOut(Math.min(1, Math.max(0, (performance.now() - gl.at) / GLIDE_MS))), k = lerp(gl.from[2], 1, t);
      const x = lerp(gl.from[0], pl.x + CARD / 2, t), y = lerp(gl.from[1], pl.y + CARD / 2, t);
      placeCard(c, x - (CARD * k) / 2, y - (CARD * k) / 2, k, lerp(gl.from[3], pl.rot || 0, t));
    } else if (G2.deal?.i === Number(i)) { // dealt from the deck: on its way out to its place
      const D = G2.deal, t = easeOut(Math.min(1, (performance.now() - D.at) / DEAL_MS)), k = lerp(D.from[2], 1, t);
      const x = lerp(D.from[0], pl.x + CARD / 2, t), y = lerp(D.from[1], pl.y + CARD / 2, t);
      placeCard(c, x - (CARD * k) / 2, y - (CARD * k) / 2, k, turning(i, pl));
    } else { const [gx, gy] = groupShift(Number(i)); placeCard(c, pl.x + gx, pl.y + gy, 1, turning(i, pl)); }
    list.push(...c.all); stack.push(c);
  }
  // Notes: everyone else's, then yours, over the cards.
  const memoLive = new Set();
  for (const [peer, o] of G2.others) (o.memos || []).forEach((sh, k) => { const c = memoInstance(peer + ":memo:" + k), [gx, gy] = o.group?.memos.has(k) ? o.group.d : [0, 0]; c.shape = sh; c.mine = false; placeMemo(c, sh[0] + MEMO / 2 + gx, sh[1] + MEMO / 2 + gy, MEMO, sh[2]); list.push(c.proxy); memoLive.add(c); });
  for (const m of myMemos().slice().sort((a, b) => (a.z || 0) - (b.z || 0))) {
    if (G2.drag?.m === m) continue;
    const c = memoInstance("me:memo:" + m.id); let [gx, gy] = groupShift(null, m); c.m = m; c.mine = true;
    const mg = G2.memoGlides.get(m);
    if (mg) { const t = easeOut(Math.min(1, (performance.now() - mg.at) / GLIDE_MS)); gx += (mg.from[0] - (m.x + MEMO / 2)) * (1 - t); gy += (mg.from[1] - (m.y + MEMO / 2)) * (1 - t); } // moving with a spread
    placeMemo(c, m.x + MEMO / 2 + gx, m.y + MEMO / 2 + gy, MEMO, m.rot || 0); list.push(c.proxy); memoLive.add(c);
  }
  for (const [k, c] of G2.memoInst) if (!memoLive.has(c) && c !== G2.drag?.mc && k !== "fly:memo") G2.memoInst.delete(k);
  // Cards no longer shown leave the board.
  const live = new Set(list);
  for (const [k, c] of G2.inst) if (!live.has(c.frame) && c !== G2.drag?.c && c !== G2.pileCard) G2.inst.delete(k);
  layoutHUD();
  // The pile's top card goes over the pile's cut, under the help button.
  const hud = G2.hud.slice();
  if (G2.top) {
    if (!G2.pileCard || G2.pileCard.i !== G2.top.i) G2.pileCard = cardInstance("pile", G2.top.i);
    const t = G2.top, s = CARD * t.k;
    placeCard(G2.pileCard, t.cx - s / 2, t.cy - s / 2, t.k, t.rot);
    const at = hud.findIndex((o) => o === G2.hudObjs.get("cut")) + 1;
    hud.splice(at, 0, ...G2.pileCard.all);
  }
  // Cards put back, flying into the deck one after another: over the pile, shrinking onto it.
  for (const f of G2.flies) {
    const p = pileGeom(), [px, py] = sw2w(p.cx, p.cy), m = easeOut(Math.min(1, Math.max(0, (performance.now() - f.at) / FLY_MS))), pk = p.s / CARD / S.cam.z;
    const k = lerp(f.from[2], pk, m), x = lerp(f.from[0], px, m), y = lerp(f.from[1], py, m);
    placeCard(f.c, x - (CARD * k) / 2, y - (CARD * k) / 2, k, lerp(f.from[3], p.rot, m));
    hud.push(...f.c.all);
  }
  // A card on its way back into the deck: between the layers at its gap.
  const held = (G2.drag?.kind === "move" || G2.drag?.kind === "new") && G2.drag.hold > 0 ? G2.drag.c : null;
  if (G2.fly || held) {
    let c = held;
    if (G2.fly) { const P = flyPose(); c = G2.fly.c; placeCard(c, P.cx - (CARD * P.k) / 2, P.cy - (CARD * P.k) / 2, P.k, P.rot); }
    const left = remaining().length, under = Math.min(4, Math.max(0, left - 1)), L = under + (left ? 1 : 0), below = L - deckFan().above(left, L);
    const ix = (o) => hud.indexOf(o);
    let at = below <= 0 ? ix(G2.hudObjs.get("under0")) : below <= under ? ix(G2.hudObjs.get("under" + (below - 1))) + 1 : -1;
    if (below <= 0 && at < 0) at = ix(G2.hudObjs.get("cut")); // no layers under the top card
    if (at < 0) at = G2.pileCard ? ix(G2.pileCard.all.at(-1)) + 1 : hud.length; // on top
    hud.splice(Math.max(0, at), 0, ...c.all);
  }
  // A note in hand, or on its way into the pad: near the pad, under its top sheet; else over everything.
  const dm = G2.drag?.kind?.startsWith("memo") ? G2.drag : null;
  let memoTop = [];
  if (dm) { const c = dm.mc; c.m = dm.m; c.mine = true; placeMemo(c, dm.cx, dm.cy, dm.ss / S.cam.z, dm.rot); if (!(dm.hold > 0)) memoTop = [c.proxy]; } // near the pile: drawn with it, under the button
  if (G2.memoFly) {
    const P = memoFlyPose(), c = memoInstance("fly:memo"), [wx, wy] = toWorld(P.sx, P.sy);
    c.m = { text: G2.memoFly.text, align: G2.memoFly.align }; c.mine = true; placeMemo(c, wx, wy, P.ss / S.cam.z, P.rot);
  }
  // The card in your hand goes over everything, the pile included.
  S.objects = [...list, ...hud, ...(G2.drag?.c && G2.drag.c !== held ? G2.drag.c.all : []), ...memoTop];
  G2.stack = G2.drag?.c ? [...stack, G2.drag.c] : stack;
  changedLive();
}

// ---- input --------------------------------------------------------------------------------------

function inCard(box, wx, wy) {
  const [lx, ly] = rotPt(wx, wy, box.cx, box.cy, -(box.rot || 0));
  return Math.abs(lx - box.cx) <= box.s / 2 && Math.abs(ly - box.cy) <= box.s / 2;
}
function myCardAt(wx, wy) {
  const mine = Object.entries(G2.me.placed).sort((a, b) => (b[1].z || 0) - (a[1].z || 0));
  for (const [i] of mine) { const c = G2.inst.get("me:" + i); if (c?.box && inCard(c.box, wx, wy)) return Number(i); }
  return null;
}
/** Someone else's card at a board point: its instance, or null. */
function otherCardAt(wx, wy) {
  let hit = null;
  for (const [k, c] of G2.inst) if (!k.startsWith("me:") && k !== "pile" && c !== G2.drag?.c && c.box && inCard(c.box, wx, wy)) hit = c;
  return hit;
}
/** Whether two cards' boxes overlap (turned squares: separated along none of their sides). */
function cardsOverlap(a, b) {
  const corners = (q) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => rotPt(q.cx + (u * q.s) / 2, q.cy + (v * q.s) / 2, q.cx, q.cy, q.rot || 0));
  const A = corners(a), B = corners(b);
  for (const q of [a, b]) for (const deg of [q.rot || 0, (q.rot || 0) + 90]) {
    const t = (deg * Math.PI) / 180, ax = Math.cos(t), ay = Math.sin(t), pr = (P) => P.map(([x, y]) => x * ax + y * ay);
    const pa = pr(A), pb = pr(B);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}
/** Whether one of your cards is under another of yours (other people's cards are always under yours). */
function myCardCovered(i) {
  const pl = G2.me.placed[i], box = G2.inst.get("me:" + i)?.box;
  if (!box) return false;
  return Object.entries(G2.me.placed).some(([j, q]) => Number(j) !== i && (q.z || 0) > (pl.z || 0) && G2.inst.get("me:" + j)?.box && cardsOverlap(box, G2.inst.get("me:" + j).box));
}
// ---- turning a card over to its definition: a corner lifts on your card (hovered, or last clicked or
// tapped) if it has one; clicking the corner turns it over, for you only.
const hasMeaning = (i) => !!AB.values?.[i]?.meaning?.trim();
const FLIP_MS = 320;
/** Your card whose corner is lifted, or null. */
function cornerCard() {
  // Hidden only while a card is actually being moved (a press that hasn't moved yet keeps it: no flicker on a click).
  const d = G2.drag;
  if (!ART || G2.intro > 0.5 || (d && d.kind !== "pan" && (d.moved || d.kind !== "move"))) return null;
  const i = G2.hoverCard ?? G2.tapCard;
  return i !== null && i in G2.me.placed && !myCardCovered(i) ? i : null; // only a card on top
}
const LIFT_MS = 140;
/** Eases the shown corner toward cornerCard(): down on the old card first, then up on the new one. True while moving. */
function liftStep() {
  const L = G2.lift, want = cornerCard(), now = performance.now(), dt = L.at ? Math.min(50, now - L.at) : 0, d = dt / LIFT_MS;
  if (want !== L.i) { if (L.i !== null && L.v > 0) L.v = Math.max(0, L.v - d); else { L.i = want; L.v = 0; } }
  else if (want !== null) L.v = Math.min(1, L.v + d);
  const moving = want !== L.i || (want !== null && L.v < 1) || !!G2.tease;
  L.at = moving ? now : 0;
  return moving;
}
/** The card whose corner is showing (lifting, lifted or folding back), or null; and how far, eased. */
// The first card with a definition put down: its corner lifts and folds back once (a tease), and the label
// "turn over for definition" stays by it until a card is first turned over.
const TEASE_MS = 900, TEASE_WAIT = 250;
function teaseK() {
  // Put down from the landing: wait until the landing has gone (the black fading would hide it).
  // Nor while anything is pressed: it starts a moment after the mouse or finger lets go.
  if (G2.tease && (G2.intro > 0.02 || G2.drag)) G2.tease.at = Math.max(G2.tease.at, performance.now() + TEASE_WAIT);
  const t = G2.tease && (performance.now() - G2.tease.at) / TEASE_MS;
  if (!G2.tease || t < 0) return 0;
  if (t >= 1 || !(G2.tease.i in G2.me.placed)) { G2.tease = null; return 0; }
  return Math.min(1, Math.sin(Math.PI * t) * 1.6); // up, held a moment, down
}
const liftShown = () => {
  if (G2.lift.i !== null && G2.lift.v > 0 && G2.lift.i in G2.me.placed) return G2.lift.i;
  return teaseK() > 0 ? G2.tease.i : null;
};
const liftK = () => (G2.lift.i !== null && G2.lift.v > 0 ? ease(G2.lift.v) : ease(teaseK()));
/** The lifted corner on screen: the card's bottom right corner c, its sides' directions ex, ey, the fold's size f
 *  (times k, as it lifts). */
function cornerGeom(i, k = 1) {
  const b = G2.inst.get("me:" + i)?.box;
  if (!b) return null;
  const dip = flipDip(i), z = S.cam.z, cx = (b.cx - S.cam.x) * z, cy = (b.cy - S.cam.y) * z, h = (b.s * z * dip) / 2, t = ((b.rot || 0) * Math.PI) / 180;
  const ex = [Math.cos(t), Math.sin(t)], ey = [-Math.sin(t), Math.cos(t)];
  const f = Math.min(36 * screenUnit(), (b.s * z) / 2 * 0.4) * dip * k; // about a fingertip, less on a small card; shrinks as the card turns
  return { c: [cx + (ex[0] + ey[0]) * h, cy + (ex[1] + ey[1]) * h], ex, ey, f, rot: b.rot || 0, cx, cy, s: 2 * h };
}
/** Whether a screen point is in card i's corner (a little more than the fold, to be easy to hit). */
function inCorner(i, sx, sy) {
  const g = cornerGeom(i);
  if (!g) return false;
  const dx = g.c[0] - sx, dy = g.c[1] - sy, u = dx * g.ex[0] + dy * g.ex[1], v = dx * g.ey[0] + dy * g.ey[1]; // in from the corner
  return u >= -4 && v >= -4 && u + v <= g.f * 1.4;
}
/** Whether a screen point is on the lifted corner: its card, or null. */
function onCorner(sx, sy) { const i = cornerCard(); return i !== null && inCorner(i, sx, sy) ? i : null; }
/** Your card (on top) whose corner is under a screen point, or null: hovering there lifts it. */
function cornerZoneAt(sx, sy) {
  const [wx, wy] = toWorld(sx, sy), i = myCardAt(wx, wy);
  return i !== null && !myCardCovered(i) && inCorner(i, sx, sy) ? i : null;
}
/** The fold, screen artwork: the flap turned up over the card, the card's corner folded back along the
 *  cut (the corner itself is cut out of the card: cornered()). It's the card's back, so it has the card's
 *  own edge: its corner's rounding and its border (width and ink), in the card's swatches. */
function cornerArt(i) {
  const g = cornerGeom(i, liftK());
  if (!g) return null;
  const { c, ex, ey, f } = g, k = g.s / CARD, card = AB.values[i].card, root = card?.items?.[0] ?? {};
  // Built square to the card in a frame over the corner (its own x along the card's), and turned with it:
  // the frame's (0, 0) is the corner folded over, (f, 0) and (0, f) the cut's ends.
  const mid = [c[0] - (ex[0] + ey[0]) * (f / 2), c[1] - (ex[1] + ey[1]) * (f / 2)];
  const r = cornerOf(card) * k, bw = root.border?.width > 0 ? root.border.width * k : 0;
  const edge = { x: 0, y: 0, w: 2 * f, h: 2 * f, corner: Math.min(r, f) }; // its far corners past the cut, so only (0, 0) rounds
  const ink = root.border?.swatch !== undefined ? { swatch: root.border.swatch } : { inks: { 0: 1 } };
  return { ...ARTWORK, ...(card?.swatches && { swatches: card.swatches }), items: [{ type: "frame", x: mid[0] - f / 2, y: mid[1] - f / 2, w: f, h: f, rotate: g.rot, clip: false, items: [
    { type: "group", mask: [{ type: "triangle", x: 0, y: 0, w: f, h: f, points: [0, 0, f, 0, 0, f] }], items: [
      { type: "rect", ...edge, swatch: "paper", knockout: true },
      ...(bw ? [{ type: "rect", ...edge, stroke: bw, ...ink }] : []), // drawn as the frame's border is
    ] },
    ...(bw ? [{ type: "line", points: [f, 0, 0, f], weight: bw, ...ink }] : []), // the fold
  ] }] };
}
/** A card's back: its word, and its definition if it has one; on an editors' board, "edit card" (faded
 *  while someone else has the card open). */
const BACKS = new Map();
const backFontIn = () => document.fonts.check('italic 700 34px "Zorzal"') && document.fonts.check('400 20px "Sato"'); // the word's font: until it's in, a back isn't kept (backWord measures with it)
const backKey = (i) => `${i}:${EDIT_KEY ? editLockedBy(i) ?? "edit" : ""}:${i18n.lang ?? ""}:${backFontIn() ? "" : "early"}`;
function backArt(i) {
  const k = backKey(i);
  let a = BACKS.get(k);
  if (a) return a;
  a = riso.artwork.parse(cardArt(backSrc(i))).artwork; // with the paper margin round it, as the front has
  // Kept once its word's font is in: measured before, its lines could be wrong (backWord).
  if (backFontIn()) BACKS.set(k, a);
  return a;
}
// "edit card" on a card's back, in card units: its box (also where a press opens the card in the maker).
const EDIT_SPOT = { x: 28, y: CARD - 64, w: 150, h: 36 };
/** The word on a card's back, as printed: as many lines as it takes (smaller type past two), and where
 *  the meaning starts under it. */
function backWord(word) {
  const lines = (size) => {
    const t = { type: "text", x: 0, y: 0, w: CARD - 56, h: 60, text: word, font: "Zorzal", weight: 700, italic: true, size, inset: 0 };
    try { return AB.art?.layoutText(t)?.length || 1; } catch { return 1; }
  };
  let size = 34, n = lines(size);
  while (n > 2 && size > 20) n = lines((size -= 2));
  const h = n * size * 1.25;
  return { size, h, below: 34 + h + (96 - 34 - 34 * 1.25) }; // one line of 34: the meaning at 96, as before
}
/** The meaning's type size: 20, or smaller (down to 11) until its lines fit the height h under the word. */
function meaningSize(text, h) {
  const lines = (size) => {
    try { return AB.art?.layoutText({ type: "text", x: 0, y: 0, w: CARD - 56, h, text, font: "Sato", weight: 400, size, inset: 0 })?.length || 1; } catch { return 1; }
  };
  let size = 20;
  while (size > 11 && lines(size) * size * 1.25 > h) size -= 1;
  return size;
}
function backSrc(i) {
  const v = AB.values[i], w = backWord(v.word), mh = CARD - (EDIT_KEY ? 170 : 130) - (w.below - 96), items = [
    { type: "rect", x: 0, y: 0, w: CARD, h: CARD, swatch: "paper", knockout: true },
    { type: "text", x: 28, y: 34, w: CARD - 56, h: w.h, text: v.word, font: "Zorzal", weight: 700, italic: true, size: w.size, inset: 0, inks: { 0: 1 } },
    { type: "text", x: 28, y: w.below, w: CARD - 56, h: mh, text: v.meaning, font: "Sato", weight: 400, size: meaningSize(v.meaning || "", mh), inset: 0, inks: { 0: 1 } },
  ];
  if (EDIT_KEY) {
    const a = editLockedBy(i) ? 0.3 : 1, s = EDIT_SPOT;
    items.push({ type: "text", x: s.x, y: s.y + 4, w: s.w, h: 26, text: i18n.t("editCard"), font: "Sato", weight: 600, size: 19, inset: 0, wrap: false, inks: { 0: a } });
    items.push({ type: "line", points: [s.x, s.y + 31, s.x + 0.62 * s.w, s.y + 31], weight: 1.6, inks: { 0: a } });
  }
  // The card's own edge: its corner's rounding and its border (width and ink, in its swatches).
  const root = v.card?.items?.[0] ?? {};
  return { ...ARTWORK, ...(v.card?.swatches && { swatches: v.card.swatches }), items: [{ type: "frame", w: CARD, h: CARD, corner: cornerOf(v.card), ...(root.border && { border: root.border }), items }] };
}
/** Your card turned over, with "edit card" under this point on screen: its index, or null. */
function editSpotAt(sx, sy) {
  if (!EDIT_KEY) return null;
  const [wx, wy] = toWorld(sx, sy), i = myCardAt(wx, wy);
  if (i === null || !G2.flipped.has(i) || G2.flips.has(i) || myCardCovered(i)) return null;
  const b = G2.inst.get("me:" + i)?.box;
  if (!b) return null;
  const [px, py] = rotPt(wx, wy, b.cx, b.cy, -(b.rot || 0)), k = CARD / b.s;
  const lx = (px - b.cx) * k + CARD / 2, ly = (py - b.cy) * k + CARD / 2, s = EDIT_SPOT;
  return lx >= s.x - 6 && lx <= s.x + s.w && ly >= s.y - 4 && ly <= s.y + s.h + 4 ? i : null;
}
// Who else is editing the deck, and the card each has open (server/edit.js): this board only listens.
const EDITORS = { peers: new Map(), mine: null, owner: false };
/** Why "edit card" is closed to you on this card: "editLockedCreator" (its creator locked it, and you
 *  aren't them), "editLocked" (someone else has it open), or null. */
function editLockedBy(i) {
  if (AB.values?.[i]?.locked && !EDITORS.owner) return "editLockedCreator";
  const id = G2.deck?.[i]?.id;
  for (const p of EDITORS.peers.values()) if (id && p.at === id && p.c !== EDITORS.mine) return "editLocked";
  return null;
}
function watchEditors() {
  if (!EDIT_KEY) return;
  // Your own maker's colour (this browser's), so a card you have open there isn't locked to you here.
  // And whether you're its creator (your browser keeps its edit key): its locked cards stay open to you.
  try { const d = JSON.parse(localStorage.getItem("values-sort-maker-1"))?.decks?.find((x) => x?.publicId === DECK_ID); EDITORS.mine = d?.color ?? null; EDITORS.owner = !!d?.editKey && !d.editor; } catch {}
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/edit/${DECK_ID}`);
  ws.onopen = () => ws.send(JSON.stringify({ t: "join", key: EDIT_KEY }));
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === "hello") { EDITORS.peers = new Map(Object.entries(m.peers || {})); }
    else if (m.t === "here") EDITORS.peers.set(m.id, { c: m.c, at: m.at });
    else if (m.t === "leave") EDITORS.peers.delete(m.id);
    else return;
    assemble();
  };
  ws.onclose = (e) => { EDITORS.peers.clear(); if (e.code !== 4003 && e.code !== 4004) setTimeout(watchEditors, 3000); };
}
/** "edit card" pressed: the card opens in the maker's editor (a tab of its own), or, if someone else has it open, you're told. */
function editFromBoard(i, wx, wy) {
  const why = editLockedBy(i);
  if (why) { G2.nope = { c: G2.inst.get("me:" + i), at: performance.now(), w: [wx, wy], text: why }; nopeSoon(); return; }
  window.open(`/make${window.RISO_RUNS ? "?engine=runs" : ""}#edit/${DECK_ID}/${EDIT_KEY}/${encodeURIComponent(G2.deck[i].id)}`, "maker-" + DECK_ID);
}
/** A card (front or back) with its bottom right corner cut away, f card units along each side, so what's
 *  under it shows: the card, its border and the paper margin round it (cardArt's bleed) all clipped to the
 *  card less that triangle. */
let CORNERED = { key: "", art: null };
function cornered(i, back, f) {
  const key = `${i}:${back && backKey(i)}:${Math.round(f)}`;
  if (CORNERED.key === key) return CORNERED.art;
  // The card's own frame (its border too) sits inside the masked group, so the mask cuts it as it prints.
  const raw = back ? backSrc(i) : AB.values[i].card, inner = raw.items[0];
  const whole = cardArt(raw), outer = whole.items[0];
  // In the outer (bleed) frame: the card's corner is at K, K; cut along x + y = 2K - f, to the frame's edges.
  const S2 = outer.w, K = BLEED + inner.w, e = 2 * K - f - S2;
  const tri = (pts) => { const xs = pts.filter((_, k) => k % 2 === 0), ys = pts.filter((_, k) => k % 2 === 1), x = Math.min(...xs), y = Math.min(...ys); return { type: "triangle", x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, points: pts }; };
  const mask = [tri([0, 0, S2, 0, S2, e]), tri([0, 0, S2, e, e, S2]), tri([0, 0, e, S2, 0, S2])];
  const art = riso.artwork.parse({ ...whole, items: [{ ...outer, items: [{ type: "group", mask, items: outer.items }] }] }).artwork;
  CORNERED = { key, art };
  return art;
}
/** How much a card is shrunk by its turning over, now (1 when it isn't turning). */
function flipDip(i) {
  if (!G2.flips.has(i)) return 1;
  const t = (performance.now() - G2.flips.get(i)) / FLIP_MS;
  return t >= 1 ? 1 : 1 - 0.14 * Math.sin(Math.PI * t);
}
function flipSoon() { requestAnimationFrame(() => { assemble(); if (G2.flips.size) flipSoon(); }); }
/** Turns your card over (or back). */
function flipCard(i) {
  if (G2.flipped.has(i)) G2.flipped.delete(i); else G2.flipped.add(i);
  const going = G2.flips.size;
  G2.flips.set(i, performance.now()); metaDone("turn");
  if (!going) flipSoon();
}
/** The selected cards turned over together: all to their backs, or, if they all show their backs, all to their fronts. */
function flipSelected() {
  const cards = [...(G2.sel?.cards || [])].filter((i) => i in G2.me.placed);
  if (!cards.length) return;
  const toFront = cards.every((i) => G2.flipped.has(i));
  for (const i of cards) if (G2.flipped.has(i) === toFront) flipCard(i);
  metaDone("flip");
}
/** The flip button by the selection, on screen: just outside its top right corner. null when nothing of yours
 *  is selected, or while anything is pressed or moving. */
function flipGeom() {
  if (!ART || G2.intro > 0.5 || G2.drag || !G2.sel) return null;
  const z = S.cam.z, boxes = [];
  for (const i of G2.sel.cards) { const b = i in G2.me.placed && G2.inst.get("me:" + i)?.box; if (b) boxes.push(b); }
  if (!boxes.length) return null;
  for (const m of G2.sel.memos) { const b = memoPose(m); if (b) boxes.push({ cx: b.cx / z + S.cam.x, cy: b.cy / z + S.cam.y, s: b.s / z, rot: b.rot }); }
  let x1 = -Infinity, y0 = Infinity;
  for (const b of boxes) for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { // their corners, turned
    const [x, y] = rotPt(b.cx + (dx * b.s) / 2, b.cy + (dy * b.s) / 2, b.cx, b.cy, b.rot || 0);
    x1 = Math.max(x1, x); y0 = Math.min(y0, y);
  }
  const u = screenUnit(), r = 20 * u, [sx, sy] = toScreen(x1, y0);
  const cx = Math.min(W - r - 8 * u, sx + r * 0.4), cy = Math.max(r + 8 * u, sy - r * 0.4);
  return { cx, cy, r, u };
}
const onFlip = (sx, sy) => { const g = flipGeom(); return !!g && Math.hypot(sx - g.cx, sy - g.cy) <= g.r + 4; };
/** The flip button: a paper circle in an ink ring, two little cards (one showing its back), and an arrow turning round them. */
function flipArt() {
  const g = flipGeom();
  if (!g) return null;
  const { cx, cy, r, u } = g, q = (v) => Math.round(v * 100) / 100, cs = r * 0.78, items = [];
  items.push({ type: "ellipse", x: q(cx - r), y: q(cy - r), w: q(2 * r), h: q(2 * r), swatch: "paper", knockout: true });
  items.push({ type: "ellipse", x: q(cx - r), y: q(cy - r), w: q(2 * r), h: q(2 * r), stroke: q(1.6 * u), inks: { 0: 1 } });
  // the back, behind and turned, hatched; the front over it, plain
  for (const [dx, dy, rot, back] of [[0.16, -0.12, 10, true], [-0.12, 0.1, -6, false]]) {
    const box = { x: q(cx + dx * r - cs / 2), y: q(cy + dy * r - cs / 2), w: q(cs), h: q(cs), rotate: rot, corner: q(2 * u) };
    items.push({ type: "rect", ...box, swatch: "paper", knockout: true });
    if (back) items.push({ type: "rect", ...box, inks: { 0: 1 }, pattern: { kind: "lines", angle: 45, spacing: q(2.4 * u), weight: 0.4, strands: 1, gaps: 0 } });
    items.push({ type: "rect", ...box, stroke: q(1.4 * u), inks: { 0: 1 } });
  }
  return roundArt({ ...ARTWORK, items });
}
const TILT = () => Math.round((Math.random() * 8 - 4) * 10) / 10; // a card's small random turn, in degrees
function onPile(sx, sy) {
  const p = pileGeom(), [lx, ly] = rotPt(sx, sy, p.cx, p.cy, -p.rot);
  return Math.abs(lx - p.cx) <= p.s / 2 && Math.abs(ly - p.cy) <= p.s / 2;
}
function onHelp(sx, sy) { const h = helpGeom(); return helpShown() > 0.5 && Math.hypot(sx - h.cx, sy - h.cy) <= h.r; }
/** How much of the help button shows, 0–1: not on the first landing (the instructions are all out on it);
 *  it grows in as you leave for the board, as the cards go into it, and from then on it's always there. */
function helpShown() {
  if (G2.boardSeen) return 1;
  if (G2.intro < 0.05) G2.boardSeen = true;
  return ease(clamp01(1 - G2.intro));
}
// A card put down eases into its slight turn over TURN_MS, instead of jumping to it.
const TURN_MS = 180;
function turning(i, pl) {
  const t = G2.turns.get(Number(i));
  if (!t) return pl.rot || 0;
  const f = (performance.now() - t.at) / TURN_MS;
  if (f >= 1) { G2.turns.delete(Number(i)); return pl.rot || 0; }
  return lerp(t.from, pl.rot || 0, ease(f));
}
function turnSoon() { requestAnimationFrame(() => { assemble(); if (G2.turns.size) turnSoon(); }); }
const topZ = () => Math.max(0, ...Object.values(G2.me.placed).map((p) => p.z || 0)) + 1;

function showIntro(on) {
  G2.introTo = on && ART ? 1 : 0;
  if (!on) { metaShow("help"); metaShow("notes"); } // on the board: where the instructions and the notes are
  // Leaving the landing for the board (the button, Escape) before any card has flown you in this visit:
  // the same flight in, from far out to your spot.
  if (!on && ART && G2.intro > 0.5 && !G2.landed && !G2.land) beginLanding();
  if (on) G2.lit.clear(); else setTip(null);
  animate();
}

// ---- pinch-zoom on touchscreens (#26) ------------------------------------------------------------

function pinchGeom() {
  const [a, b] = [...G2.touches.values()];
  return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) };
}
/** The board point between the fingers stays between them: zoom by their spread, pan by their middle. */
function startPinch() { const g = pinchGeom(); G2.drag = { kind: "pinch", d0: g.dist, z0: S.cam.z, at: toWorld(g.mid[0], g.mid[1]) }; }
function pinchTo() {
  const d = G2.drag, g = pinchGeom(), z = Math.min(8, Math.max(0.02, d.z0 * g.dist / d.d0));
  S.cam = { z, x: d.at[0] - g.mid[0] / z, y: d.at[1] - g.mid[1] / z };
  cameraMoved(); // keeps the camera on the board (#22)
}

ov.addEventListener("pointerdown", (e) => {
  if (PRESET !== "play") return;
  e.stopImmediatePropagation(); e.preventDefault();
  const pick = langAt(e.clientX, e.clientY);
  if (pick) { i18n.set(pick); return; } // the language switch, top left
  if (e.pointerType === "touch") {
    G2.touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (G2.touches.size === 1) G2.primary = e.pointerId;
    if (G2.touches.size >= 2) {
      // A second finger pinches (and pans), even when the first was on a card: that card goes back where
      // it was. Not with a card just taken off the deck in hand.
      const d = G2.drag;
      if (G2.touches.size === 2 && d?.kind === "ins" && d.from) { d.ic.x = d.from[0]; d.ic.y = d.from[1]; G2.drag = null; }
      if (G2.touches.size === 2 && d?.kind === "move") G2.drag = null; // its place wasn't changed yet: it stays put
      if (G2.touches.size === 2 && ART && G2.introTo > 0.5 && (!G2.drag || G2.drag.kind === "lpan")) { ov.setPointerCapture(e.pointerId); const g = pinchGeom(); G2.drag = { kind: "lpinch", d0: g.dist, z0: G2.lcam.z, at: toLanding(g.mid[0], g.mid[1]) }; }
      else if (G2.touches.size === 2 && G2.introTo < 0.5 && (!G2.drag || G2.drag.kind === "pan")) { ov.setPointerCapture(e.pointerId); startPinch(); }
      assemble();
      return;
    }
  }
  if (e.button !== 0) return;
  ov.setPointerCapture(e.pointerId);
  const sx = e.clientX, sy = e.clientY, [wx, wy] = toWorld(sx, sy);
  if (onHelp(sx, sy)) { metaDone("help"); showIntro(G2.introTo < 0.5); return; }
  // Writing a note: a press anywhere but on it finishes.
  const onEdit = G2.edit && memoAt(wx, wy) === G2.edit;
  if (G2.edit && !onEdit) doneMemo();
  if (onPad(sx, sy) && myMemos().length < MEMO_MAX) { // a blank note off the pad
    const q = padGeom(), [cx, cy] = toWorld(q.cx, q.cy);
    metaDone("notes");
    G2.drag = { kind: "memo-new", m: { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: "" }, mc: memoInstance("hand:memo"), sx, sy, off: [q.cx - sx, q.cy - sy], cx, cy, ss: q.s, rot: q.rot, moved: false, hold: 0, tilts: fanTilts() };
    assemble(); return;
  }
  if (memoTime() || G2.introTo < 0.5) {
    const m = memoAt(wx, wy);
    if (m) {
      m.z = Math.max(0, ...myMemos().map((x) => x.z || 0)) + 1; // brought to the top
      const z = S.cam.z;
      G2.drag = { kind: "memo", m, mc: memoInstance("hand:memo"), sx, sy, off: [(m.x + MEMO / 2 - wx) * z, (m.y + MEMO / 2 - wy) * z], cx: m.x + MEMO / 2, cy: m.y + MEMO / 2, ss: MEMO * S.cam.z, rot: m.rot || 0, moved: false, hold: 0, left: true, tilts: fanTilts() };
      assemble(); return;
    }
  }
  if (ART && onNoticeDock(sx, sy)) {
    const c = takeNotice();
    if (G2.intro > 0.5) { // on the landing: in hand, from its corner
      const [lx, ly] = toLanding(sx, sy);
      G2.drag = { kind: "ins", ic: c, off: [c.x - lx, c.y - ly], sx, sy, moved: false, note: true };
    } else { // on the board: the landing comes back, and the notice goes onto the pile with it
      [c.x, c.y, c.rot] = noticeSpot();
      G2.note.outTo = 0; showIntro(true);
    }
    assemble(); return;
  }
  if (ART && G2.intro > 0.5 && e.pointerType === "touch") {
    // On touch there's no hover: a tap on a tip phrase opens it, a tap anywhere else closes it.
    const l = !(G2.top && onPile(sx, sy)) ? linkUnder(sx, sy) : null;
    if (l) { followLink(l); return; }
    const t = !(G2.top && onPile(sx, sy)) ? tipUnder(sx, sy) : null;
    if (t && (G2.pins.has(t.tip) || (G2.itip?.tip === t.tip && G2.itip.c === t.c))) { togglePin(G2.itip?.tip === t.tip ? G2.itip : t); return; }
    if (t) { setTip(t); assemble(); return; }
    // A tap on the open tip: it stays (kept, like a card) and comes along with the finger.
    if (G2.itip && onOpenTip(sx, sy)) {
      const it = G2.itip; togglePin(it);
      const c = G2.pins.get(it.tip), [lx, ly] = toLanding(sx, sy);
      if (c) { G2.drag = { kind: "ins", ic: c, off: [c.x - lx, c.y - ly], sx, sy, moved: false, from: [c.x, c.y] }; assemble(); return; }
    }
    if (G2.itip) { setTip(null); assemble(); }
  }
  if (ART && G2.intro > 0.5 && !(G2.top && onPile(sx, sy))) {
    const j = insAt(sx, sy);
    if (j !== null) {
      const tip = tipUnder(sx, sy); // pressed on a tip's phrase: a click (no drag) keeps or takes off its tip; on a link, follows it
      const c = G2.ins.splice(j, 1)[0]; G2.ins.push(c); // brought to the top
      const [lx, ly] = toLanding(sx, sy);
      G2.drag = { kind: "ins", ic: c, off: [c.x - lx, c.y - ly], sx, sy, moved: false, tip, link: tip ? null : linkUnder(sx, sy), from: [c.x, c.y] };
      assemble(); return;
    }
  }
  if (ART && pileEmpty() && !G2.spread?.waiting) {
    const on = onPile(sx, sy);
    if (e.pointerType !== "mouse" && on !== G2.endOver) { G2.endOver = on; animate(); if (on && G2.endUp < 0.5) return; } // a tap on it, tucked: it comes out
    // On the landing (the cards all down: a reload, say), the end card is the way on to the board.
    if (on && G2.intro > 0.5 && !endLinkAt(sx, sy)) { showIntro(false); return; }
  }
  const link = endLinkAt(sx, sy);
  if (link === "keep") { keepSpread(); return; }
  if (link === "putBack") { putBackSpread(); return; }
  if (G2.spread?.waiting) keepSpread(); // any other press keeps the spread, and goes on as a press
  if (link === "finish") { finish(true); return; }
  if (link === "reset") { if (G2.confirmReset) startOver(); else { G2.confirmReset = true; assemble(); } return; }
  if (G2.confirmReset) { G2.confirmReset = false; assemble(); }
  if (G2.finish) { finish(false); return; }
  if (G2.top && onPile(sx, sy)) {
    if (!(G2.preDeal && performance.now() - G2.preDeal.at < 900)) G2.preDeal = snapshot(); // a double-click's first press: how things were
    if (ART && G2.intro > 0.5 && !G2.landed) beginLanding(); // the first card off the deck this visit: the view starts far out
    const p = pileGeom(), c = cardInstance("drag", G2.top.i);
    G2.drag = { kind: "new", i: G2.top.i, c, fromPile: true, sx, sy, k0: p.s / CARD / S.cam.z, k0s: p.s / CARD, off: [p.cx - sx, p.cy - sy], moved: false, intro0: G2.intro, hold: 0, slot: 0.35 + Math.random() * 0.3, tilts: fanTilts() };
    dragTo(sx, sy);
    return;
  }
  if (G2.intro > 0.5) { if (e.pointerType === "touch") G2.drag = { kind: "lpan", sx, sy, lcam: { ...G2.lcam } }; return; } // the landing pans on its own camera
  if (onFlip(sx, sy)) { flipSelected(); return; } // the flip button: the selection stays
  { const ei = editSpotAt(sx, sy); if (ei !== null) { editFromBoard(ei, wx, wy); return; } } // "edit card", on a card turned over
  const corner = onCorner(sx, sy);
  if (corner !== null) { flipCard(corner); return; }
  const i = myCardAt(wx, wy);
  if (i === null) G2.tapCard = null; // the corner drops when something else is pressed
  if (i !== null) {
    if (e.pointerType === "touch") G2.tapCard = i; // no hover on a touch screen: the card last tapped keeps its corner up
    const covered = myCardCovered(i), pl = G2.me.placed[i]; pl.z = topZ();
    const c = instance("me:" + i, i);
    G2.drag = { kind: "move", i, c, sx, sy, off: [pl.x - wx, pl.y - wy], moved: false, covered, hold: 0, slot: 0.35 + Math.random() * 0.3, tilts: fanTilts() };
    // A selected card brings the rest of the selection along; any other card ends the selection.
    if (G2.sel?.cards.has(i) && selCount() > 1) G2.drag.group = { from: [pl.x, pl.y], cards: [...G2.sel.cards].filter((j) => j !== i && j in G2.me.placed), memos: [...G2.sel.memos].filter((m) => myMemos().includes(m)) };
    else if (G2.sel) G2.sel = null;
    G2.inst.set("me:" + i, c);
    assemble(); return;
  }
  // Someone else's card: say only they can move it, on the card itself.
  const theirs = otherCardAt(wx, wy);
  if (theirs) { G2.nope = { c: theirs, at: performance.now(), w: [wx, wy] }; nopeSoon(); }
  // Empty board: a mouse drag draws a box round your cards to select them (scrolling pans). On touch a drag
  // pans; pressed and held first, it selects.
  if (e.pointerType !== "touch") { if (!theirs) { G2.drag = { kind: "sel", sx, sy, x1: sx, y1: sy, add: e.shiftKey, base: e.shiftKey ? G2.sel : null }; } return; }
  const d = { kind: "pan", sx, sy, cam: { ...S.cam } };
  d.holdTimer = setTimeout(() => { if (G2.drag === d && !theirs) { G2.drag = { kind: "sel", sx, sy, x1: sx, y1: sy, base: null }; navigator.vibrate?.(8); assemble(); } }, SEL_HOLD_MS);
  G2.drag = d;
}, true);

function dragTo(sx, sy) {
  const d = G2.drag, z = S.cam.z;
  if (d.kind === "sel") { d.x1 = sx; d.y1 = sy; if (Math.hypot(sx - d.sx, sy - d.sy) > 4) d.moved = true; selectIn(d); assemble(); return; }
  if (d.kind === "pan" && d.holdTimer && Math.hypot(sx - d.sx, sy - d.sy) > 8) { clearTimeout(d.holdTimer); d.holdTimer = null; }
  if (d.kind === "pan") { S.cam = { ...d.cam, x: d.cam.x - (sx - d.sx) / z, y: d.cam.y - (sy - d.sy) / z }; cameraMoved(); return; }
  if (Math.hypot(sx - d.sx, sy - d.sy) > 4 && !d.moved && d.kind === "ins" && d.ic.j === AB.coverJ) metaDone("cover");
  if (Math.hypot(sx - d.sx, sy - d.sy) > 4 && !d.moved && d.kind === "ins" && d.ic.j === AB.firstStdJ) metaShow("pile");
  if (Math.hypot(sx - d.sx, sy - d.sy) > 4 && !d.moved) { d.moved = true; if (d.kind === "new" && !(ART && d.intro0 > 0.5)) showIntro(false); }
  if (d.kind === "ins") { const [lx, ly] = toLanding(sx, sy); d.ic.x = lx + d.off[0]; d.ic.y = ly + d.off[1]; assemble(); return; }
  if (d.kind === "memo" || d.kind === "memo-new") {
    // On screen: a board note's size away from the pad, the pad's size near it (and its turn).
    d.ss0 ??= d.ss;
    const q = padGeom(), padness = memoNearPad(d, sx, sy), rot0 = d.kind === "memo" ? d.m.rot || 0 : 0;
    d.ss = lerp(MEMO * z, q.s, padness); d.rot = lerp(rot0, q.rot, padness);
    const k = d.ss / d.ss0;
    [d.cx, d.cy] = toWorld(sx + d.off[0] * k, sy + d.off[1] * k);
    if (G2.edit === d.m && d.moved) doneMemo();
    assemble(); return;
  }
  if (d.kind === "lpan") { metaDone("explore"); G2.lcam = { ...d.lcam, x: d.lcam.x - (sx - d.sx) / d.lcam.z, y: d.lcam.y - (sy - d.sy) / d.lcam.z }; assemble(); return; }
  if (d.kind === "new" && ART && d.intro0 > 0.5) {
    // The first card off the deck: the farther it goes, the thinner the black and the nearer the
    // instruction cards to the button.
    d.progress = clamp01(Math.hypot(sx - d.sx, sy - d.sy) / (0.45 * Math.min(W, H)));
    G2.intro = G2.introTo = 1 - d.progress;
  }
  if (d.kind === "new") {
    // Leaving the pile, the card shrinks from its pile size to its size on the board.
    // Sized on screen (from the pile's size to a board card's at the view it's headed for), so a view
    // flying in (the landing) doesn't shrink or grow it in the hand.
    d.last = [sx, sy];
    const t = ease(clamp01(Math.hypot(sx - d.sx, sy - d.sy) / (240 * screenUnit()))), zT = G2.land ? G2.land.to.z : S.cam.z;
    const ks = lerp(d.k0s, zT, t), k = ks / S.cam.z, rot = lerp(-12.2, 0, t);
    const scx = sx + d.off[0] * (ks / d.k0s), scy = sy + d.off[1] * (ks / d.k0s), [wx, wy] = toWorld(scx, scy), s = CARD * k;
    d.k = k; d.rot = rot; d.x = wx - s / 2; d.y = wy - s / 2;
    placeCard(d.c, d.x, d.y, k, rot);
    // Once it has been out of the deck's reach, bringing it back is a skip: the deck reaches for it, and
    // it goes back in around the middle, as a card from the board does (not the first card, on the landing).
    if (!(ART && d.intro0 > 0.5)) {
      const p = pileGeom(), r = Math.hypot(sx - p.cx, sy - p.cy), R = p.s * 0.3 + 240 * screenUnit();
      if (r > R) d.left = true;
      if (d.left) { d.close = clamp01(1 - r / R); d.toCard = [sx - p.cx, sy - p.cy]; d.hold = r < R ? 1 : 0; if ((d.hold > 0) !== ((d.on || 0) >= 1) || (d.hold === 0 && d.on > 0)) reachSoon(d); }
    }
  } else {
    // Nearing the deck it takes the deck's size and turn (as one taken off the deck takes the board's),
    // and the deck opens a little at the card's gap.
    const [wx, wy] = toWorld(sx, sy), pl = G2.me.placed[d.i], p = pileGeom();
    const near = Math.hypot(sx - p.cx, sy - p.cy) - p.s * 0.3, t = ease(clamp01(1 - near / (240 * screenUnit())));
    const k = lerp(1, p.s / CARD / S.cam.z, t), rot = lerp(pl.rot || 0, p.rot, t);
    const cx = wx + (d.off[0] + CARD / 2) * k, cy = wy + (d.off[1] + CARD / 2) * k;
    // The deck reaches out to meet it: the lift grows as it nears, peaks halfway in, and eases back as it
    // arrives over the deck (so letting go there just carries on settling).
    d.close = clamp01(1 - Math.hypot(sx - p.cx, sy - p.cy) / (p.s * 0.3 + 240 * screenUnit()));
    d.toCard = [sx - p.cx, sy - p.cy];
    d.hold = t; d.k = k;
    if ((t > 0) !== ((d.on || 0) >= 1) || (t === 0 && d.on > 0)) reachSoon(d); d.rot = rot; d.x = cx - (CARD * k) / 2; d.y = cy - (CARD * k) / 2;
    placeCard(d.c, d.x, d.y, k, rot);
  }
  assemble();
  share();
}
ov.addEventListener("pointermove", (e) => {
  if (PRESET !== "play") return;
  e.stopImmediatePropagation();
  if (G2.touches.has(e.pointerId)) G2.touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (G2.drag?.kind === "pinch") { if (G2.touches.size >= 2) pinchTo(); return; }
  if (G2.drag?.kind === "lpinch") {
    if (G2.touches.size >= 2) {
      const d = G2.drag, g = pinchGeom(), z0 = G2.lcam.z0, z = Math.min(z0 * LCAM_ZOOM[1], Math.max(z0 * LCAM_ZOOM[0], d.z0 * g.dist / d.d0));
      G2.lcam = { ...G2.lcam, z, x: d.at[0] - g.mid[0] / z, y: d.at[1] - g.mid[1] / z }; metaDone("explore"); assemble();
    }
    return;
  }
  if (e.pointerType === "touch" && e.pointerId !== G2.primary) return; // an extra finger
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  G2.cursor = [Math.round(wx), Math.round(wy)];
  if (G2.drag) dragTo(e.clientX, e.clientY);
  else {
    const sx = e.clientX, sy = e.clientY;
    // Over one of your cards (a mouse), its corner lifts if it has a definition.
    if (e.pointerType === "mouse" && G2.intro < 0.5) {
      const h = cornerZoneAt(sx, sy);
      if (h !== G2.hoverCard) { G2.hoverCard = h; assemble(); }
    }
    // On the landing, hovering the deck brings it up out of the corner.
    if (ART && G2.intro > 0.5) { const up = onPile(sx, sy) ? 1 : 0; if (up !== G2.deckUpTo) { G2.deckUpTo = up; animate(); } }
    // The end card, tucked away: the pointer on it brings it out.
    if (ART && pileEmpty() && e.pointerType === "mouse") { const on = onPile(sx, sy); if (on !== G2.endOver) { G2.endOver = on; animate(); } }
    // Over the notice in its corner, it comes out a little.
    const onNote = ART && onNoticeDock(sx, sy);
    if ((onNote ? 1 : 0) !== G2.note.outTo) { G2.note.outTo = onNote ? 1 : 0; animate(); }
    // On the landing, a tip phrase under the pointer opens its tip; the arrow follows the pointer.
    let phrase = null;
    if (ART && G2.intro > 0.5) {
      phrase = !(G2.top && onPile(sx, sy)) ? tipUnder(sx, sy) : null;
      if (G2.muted && phrase?.tip !== G2.muted) G2.muted = null;
      const t = phrase && phrase.tip !== G2.muted ? phrase : null;
      if (t || G2.itip) { setTip(t); assemble(); }
      // A link under the pointer: its label shows where it goes (and stops asking once left).
      const l = !phrase && !(G2.top && onPile(sx, sy)) ? linkUnder(sx, sy) : null;
      if (l?.link !== G2.ilink?.link) { G2.ilink = l; if (G2.linkArm && l?.link !== G2.linkArm) G2.linkArm = null; assemble(); }
      if (l) phrase = l;
    }
    const onIns = ART && G2.intro > 0.5 && !(G2.top && onPile(sx, sy)) && insAt(sx, sy) !== null;
    const es = editSpotAt(sx, sy);
    ov.style.cursor = es !== null ? (editLockedBy(es) ? "not-allowed" : "pointer") : langAt(sx, sy) || onFlip(sx, sy) ? "pointer" : onNote ? "grab" : phrase ? "pointer" : onHelp(sx, sy) || onPile(sx, sy) || endLinkAt(sx, sy) ? "pointer" : onIns || (G2.intro < 0.5 && myCardAt(wx, wy) !== null) ? "grab" : "default";
  }
  sendMove();
}, true);
ov.addEventListener("pointerup", (e) => {
  if (PRESET !== "play") return;
  e.stopImmediatePropagation();
  G2.touches.delete(e.pointerId);
  if (G2.drag?.kind === "lpinch") { G2.drag = null; G2.primary = null; return; }
  if (G2.drag?.kind === "pinch") {
    // One finger left: it carries on panning.
    const [id, rest] = [...G2.touches.entries()][0] || [];
    G2.drag = rest && G2.touches.size === 1 ? { kind: "pan", sx: rest[0], sy: rest[1], cam: { ...S.cam } } : null;
    G2.primary = G2.drag ? id : null;
    return;
  }
  if (e.pointerType === "touch" && e.pointerId !== G2.primary) return; // an extra finger lifted: the card stays in hand
  if (e.pointerType === "touch") G2.primary = null;
  const d = G2.drag; G2.drag = null; ov.style.cursor = "default";
  if (!d) return;
  if (d.holdTimer) clearTimeout(d.holdTimer);
  if (d.kind === "sel") { if (!d.moved) G2.sel = null; else if (!selCount()) G2.sel = null; assemble(); return; } // a click on the board: nothing selected
  if (d.kind === "pan" && !d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8 && G2.sel) { G2.sel = null; assemble(); }
  if (d.kind === "memo-new") {
    if (!d.moved) { assemble(); return; } // a click: nothing taken
    // Let go over the pile, or brought back to it after leaving: it goes back in. Anywhere else it's put down,
    // even close by.
    if (d.left ? d.hold > 0 : onPad(e.clientX, e.clientY)) { memoAway(d); return; }
    const m = d.m, z = Math.max(0, ...myMemos().map((x) => x.z || 0)) + 1;
    Object.assign(m, { x: Math.round(d.cx - MEMO / 2), y: Math.round(d.cy - MEMO / 2), rot: TILT(), z });
    myMemos().push(m); save(); share();
    if (!G2.memoMeta && !G2.metaGone.has("memo")) { G2.memoMeta = m; metaShow("memo"); setTimeout(() => metaDone("memo"), DISCARD_MS); }
    editMemo(m); return; // straight to writing on it
  }
  if (d.kind === "memo") {
    if (d.moved && d.hold > 0) { memoAway(d); return; }
    if (d.moved) { d.m.x = Math.round(d.cx - MEMO / 2); d.m.y = Math.round(d.cy - MEMO / 2); save(); share(); assemble(); return; }
    // A click: write on it. A second click soon after: its words line up the next way (left, centre, right).
    const now = performance.now(), dbl = G2.memoClick?.m === d.m && now - G2.memoClick.at < 400;
    G2.memoClick = dbl ? null : { m: d.m, at: now };
    if (dbl) { d.m.align = ((d.m.align || 0) + 1) % 3; save(); share(); }
    editMemo(d.m); return;
  }
  if (d.kind === "ins" && !d.moved && d.note) {
    const [x1, y1, r1] = noticeSpot();
    G2.note.glide = { x0: d.ic.x, y0: d.ic.y, r0: d.ic.rot, x1, y1, r1, t: 0 }; G2.note.outTo = 0; animate(); return;
  }
  if (d.kind === "ins" && !d.moved && d.link) { followLink(d.link); return; }
  if (d.kind === "ins" && !d.moved && d.tip) { togglePin(G2.itip?.tip === d.tip.tip ? G2.itip : d.tip); return; }
  if (d.kind === "ins") { G2.tipAt = null; assemble(); return; } // the tip comes back, placed afresh
  if (d.kind === "new" && ART && d.intro0 > 0.5 && d.moved && !((d.progress || 0) >= 0.5 && !onPile(e.clientX, e.clientY))) {
    showIntro(true); assemble(); return; // not far enough: the card goes back, the black comes back
  }
  if (d.kind === "new" && ART && d.intro0 > 0.5) showIntro(false); // far enough, or a click: the rest of the way by itself
  if (d.kind === "new") {
    if (d.left && d.hold > 0) { backToDeck(d); save(); return; } // brought back: skipped, into the deck
    const click = !d.moved; // a click on the deck (on the landing too, which it leaves): it deals the card
    if (!click && (!d.moved || onPile(e.clientX, e.clientY))) { assemble(); return; } // back onto the pile
    // Lands at its board size with a slight turn, like a card put down by hand.
    let s = CARD, cx = d.x + CARD * d.k / 2, cy = d.y + CARD * d.k / 2;
    if (click) {
      // Leaving the landing, the view flies in: the card's spot and its way there are in the view being landed in.
      // (Measured as the board will be: that view, the deck standing up in its corner.)
      const cam = S.cam, intro = G2.intro;
      if (G2.land) S.cam = G2.land.to;
      G2.intro = 0;
      const p = pileGeom(), [fx, fy] = toWorld(p.cx, p.cy);
      [cx, cy] = dealSpot(G2.land ? [W / 2, H / 2] : null); // leaving the landing: the middle of the view flown into
      S.cam = cam; G2.intro = intro;
      d.rot = p.rot;
      G2.deal = { i: d.i, from: [fx, fy, p.s / CARD / S.cam.z], at: performance.now() }; dealSoon();
    } else if (G2.land) { // let go while the view flies in: where it was on screen, in the view being landed in
      const T = G2.land.to, px = (cx - S.cam.x) * S.cam.z, py = (cy - S.cam.y) * S.cam.z;
      cx = T.x + px / T.z; cy = T.y + py / T.z;
    }
    metaDone("pile"); // the first card is played
    G2.me.placed[d.i] = { x: Math.round(cx - s / 2), y: Math.round(cy - s / 2), rot: TILT(), z: topZ() };
    G2.turns.set(d.i, { from: d.rot || 0, at: performance.now() }); turnSoon();
    d.c.key = "me:" + d.i; G2.inst.set(d.c.key, d.c); // now one of your cards on the board
    if (G2.turnCard == null && hasMeaning(d.i) && !G2.metaGone.has("turn")) { // the first with a definition: tease its corner
      G2.turnCard = d.i; G2.tease = { i: d.i, at: performance.now() + TEASE_WAIT }; metaShow("turn"); requestRender();
    }
    // The first card drawn (or the second, when the first says to turn it over): it can go back.
    // It goes after a little while, or once another card is put down.
    if (G2.discardCard != null && G2.discardCard !== d.i) metaDone("discard");
    if (G2.discardCard == null && G2.turnCard !== d.i && !G2.metaGone.has("discard")) { G2.discardCard = d.i; metaShow("discard"); setTimeout(() => metaDone("discard"), DISCARD_MS); }
    if (G2.intro > 0) G2.lit.add(d.c); // put down during the landing: it was never under the black
    save();
  } else if (d.kind === "move" && d.moved && (d.hold > 0 || onPile(e.clientX, e.clientY))) { // the deck reached for it: it goes in
    // The rest of a selection goes in too, each somewhere around the middle; its notes stay where they were.
    for (const j of d.group?.cards || []) intoDeck(j);
    backToDeck(d); if (G2.sel) G2.sel = null; save();
  } else if (d.kind === "move" && d.moved) {
    const pl = G2.me.placed[d.i], k = d.k || 1; pl.x = Math.round(d.x + (CARD * (k - 1)) / 2); pl.y = Math.round(d.y + (CARD * (k - 1)) / 2);
    if (d.group) { // the selection comes along, keeping its layout
      const [dx, dy] = [pl.x - d.group.from[0], pl.y - d.group.from[1]];
      for (const j of d.group.cards) { const q = G2.me.placed[j]; if (q) { q.x += dx; q.y += dy; } }
      for (const m of d.group.memos) { m.x += dx; m.y += dy; }
      share();
    }
    save();
  } else if (d.kind === "move") {
    // A click: a card under another comes forward; one on top straightens, or (straight) tilts again.
    // The turn waits out a double-click (which marks the card instead), so a double-click doesn't turn it.
    if (!d.covered) {
      clearTimeout(G2.tiltTimer);
      G2.tiltTimer = setTimeout(() => {
        const pl = G2.me.placed[d.i]; if (!pl) return;
        const from = pl.rot || 0;
        pl.rot = from ? 0 : TILT() || 1;
        G2.turns.set(d.i, { from, at: performance.now() }); turnSoon(); save(); share();
      }, DBL_MS);
    }
    save();
  }
  assemble(); share();
}, true);
// The instructions are a page, not the board: no zooming or panning under them.
// "zoom and pan to explore" is for the moment after the cover is first let go: anything else done then
// (another press, the wheel, a key), and it goes. Picking the cover up again keeps it. (After the
// pointerdown above, which has set what's being dragged.)
// "drag to start" likewise: anything done other than picking the cover up, and it goes.
const exploreOver = () => { metaDone("cover"); if (G2.metaShown.has("explore")) metaDone("explore"); titleGo(); };
addEventListener("pointerdown", (e) => { if (e.target === ov && !langAt(e.clientX, e.clientY)) titleGo(); }, true); // the title fills on any press, the cover's too
// The board's own listeners stop the event, so these listen first, on the window, and look once it's been
// handled (not in a microtask: those run between an event's listeners).
addEventListener("pointerdown", (e) => { if (e.target === ov && !langAt(e.clientX, e.clientY)) setTimeout(() => { if (!(G2.drag?.kind === "ins" && G2.drag.ic.j === AB.coverJ)) exploreOver(); }); }, true);
addEventListener("wheel", (e) => { if (e.target === ov) exploreOver(); }, { capture: true, passive: true });
// Keys with ⌘, Ctrl or Option (a screenshot, switching apps) and modifier keys alone aren't playing.
addEventListener("keydown", (e) => { if (!(e.metaKey || e.ctrlKey || e.altKey || ["Shift", "Meta", "Control", "Alt", "CapsLock"].includes(e.key))) exploreOver(); }, true);
ov.addEventListener("wheel", (e) => {
  if (PRESET !== "play" || G2.introTo <= 0.5) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!ART || !G2.lcam) return;
  // The landing zooms and pans on its own camera; the board's stays put.
  if (e.ctrlKey || e.metaKey) landingZoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.01)));
  else landingPanBy(-e.deltaX, -e.deltaY);
  // The cards moved under the pointer: an open tip's arrow stays on the pointer, and the tip closes
  // once its phrase is no longer under it.
  if (G2.itip && !G2.drag) {
    const t = !(G2.top && onPile(e.clientX, e.clientY)) ? tipUnder(e.clientX, e.clientY) : null;
    setTip(t && t.tip === G2.itip.tip && t.c === G2.itip.c ? t : null); assemble();
  }
}, { capture: true, passive: false });
ov.addEventListener("pointercancel", (e) => { if (PRESET === "play") { G2.touches.delete(e.pointerId); G2.drag = null; assemble(); } }, true);
const DBL_MS = 300; // a click's turn waits this long for a second click
ov.addEventListener("dblclick", (e) => {
  clearTimeout(G2.tiltTimer);
  if (PRESET !== "play") return;
  e.stopImmediatePropagation(); e.preventDefault();
  if (G2.intro > 0.5) return;
  if (onDeckSpot(e.clientX, e.clientY)) { spreadAll(); return; } // the deck: every card out
  const [wx, wy] = toWorld(e.clientX, e.clientY), i = myCardAt(wx, wy);
  if (i === null) return;
  // Step 3: a card that wakes you up in the morning, marked in your ink.
  const pl = G2.me.placed[i]; if (pl.hl) delete pl.hl; else pl.hl = 1;
  save(); share(); requestRender();
}, true);
addEventListener("keydown", (e) => {
  if (PRESET !== "play") return;
  e.stopImmediatePropagation();
  if (memoInput && e.target === memoInput) { if (e.key === "Escape") doneMemo(); else memoArrow(e); return; } // writing a note: the keys are the note's
  if (e.key === "Escape" && G2.spread?.waiting) { putBackSpread(); return; }
  if (e.key === "Escape") { if (G2.sel) { G2.sel = null; assemble(); } else if (G2.finish) finish(false); else showIntro(false); }
  else if (e.key === "?") showIntro(true);
  else if (e.key === " " && !e.repeat && G2.sel?.cards.size) { e.preventDefault(); flipSelected(); } // space: the selection turns over
  else if ((e.metaKey || e.ctrlKey) && ["=", "+", "-", "0"].includes(e.key)) {
    e.preventDefault();
    if (G2.introTo > 0.5) { if (ART && G2.lcam) { if (e.key === "0") { metaDone("explore"); G2.lcam = { ...G2.lcam, z: G2.lcam.z0 }; assemble(); } else landingZoomAt(W / 2, H / 2, e.key === "-" ? 0.8 : 1.25); } return; }
    if (e.key === "0") zoomAt(W / 2, H / 2, startZoom() / S.cam.z); else zoomAt(W / 2, H / 2, e.key === "-" ? 0.8 : 1.25);
  }
}, true);

// ---- the frame: animation and layout -------------------------------------------------------------

let animating = false;
// ---- a card back into the deck: dropped on the deck, it goes in somewhere around the middle (35–65% down);
// the deck opens at that point as the card nears it; let go, the card slides into the gap and the deck settles back.
const FLY_MS = 560;
const flyT = () => (G2.fly ? Math.min(1, (performance.now() - G2.fly.at) / FLY_MS) : 1);
/** How open the deck is (e, 0–1) and how many of its layers are above the gap, for n cards in it and L layers drawn. */
const HOLD_FAN = 1; // how far the deck fans, at most, reaching for a card held near it
const REACH = 0.55; // how far the layers above the gap travel toward the card, of the way to it
/** The deck reaching for a held card: the moment the card is near, it springs out toward it, fanned
 *  (d.on, 0–1); as the card comes in, the deck comes back in with it. */
function reachOf(d) {
  const far = 1 - (d.close || 0), on = d.on || 0;
  return { e: HOLD_FAN * on * (0.3 + 0.7 * far), dx: d.toCard[0] * REACH * on, dy: d.toCard[1] * REACH * on };
}
const REACH_MS = 320;
/** Moves d.on toward 1 while the card is near and 0 when it leaves, easing in and out over REACH_MS. */
function reachSoon(d) {
  if (d.reachLoop) return;
  d.reachLoop = true;
  const step = () => {
    if (G2.drag !== d) { d.reachLoop = false; return; }
    const to = d.hold > 0 ? 1 : 0, now = performance.now();
    if (d.onTo !== to) { d.onTo = to; d.onFrom = d.on || 0; d.onAt = now; }
    const t = Math.min(1, ((now - d.onAt) / REACH_MS) * (1 / Math.max(0.3, Math.abs(to - d.onFrom))));
    d.on = lerp(d.onFrom, to, ease(t));
    assemble();
    if (t < 1) requestAnimationFrame(step); else d.reachLoop = false;
  };
  requestAnimationFrame(step);
}
function deckFan() {
  const F = G2.fly, d = (G2.drag?.kind === "move" || G2.drag?.kind === "new") && (G2.drag.hold > 0 || G2.drag.on > 0) ? G2.drag : null;
  if (F) {
    // After release it opens no further: it settles back from the moment you let go, as the card slides in.
    const t = flyT(), r = 1 - easeOut(t);
    return { e: F.e0 * r, dx: F.v0[0] * r, dy: F.v0[1] * r, tilts: F.tilts, above: (n, L) => (n ? Math.round((F.k / n) * L) : 0) };
  }
  if (d) { const r = reachOf(d); return { ...r, tilts: d.tilts, above: (n, L) => (n ? Math.round((slotOf(d, n) / n) * L) : 0) }; }
  return { e: 0, dx: 0, dy: 0, tilts: [], above: () => 0 };
}
/** The held card's place in a deck of n: 0 on top. */
const slotOf = (d, n) => Math.min(n, Math.floor(n * d.slot));
/** A turn for each layer of the deck as it opens, different every time: either way, 3–11°. */
const fanTilts = () => Array.from({ length: 6 }, () => (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 8));
/** The card's way into the deck: from where it was dropped (board units) to the deck's place, at the deck's size. */
function flyPose() {
  const F = G2.fly, p = pileGeom(), [cx, cy] = sw2w(p.cx, p.cy), m = easeOut(Math.min(1, flyT() / 0.7));
  return { cx: lerp(F.from.cx, cx, m), cy: lerp(F.from.cy, cy, m), k: lerp(F.from.k, p.s / CARD / S.cam.z, m), rot: lerp(F.from.rot, p.rot, m) };
}
function flySoon() {
  if (G2.flyLoop) return;
  G2.flyLoop = true;
  const step = () => {
    let go = false;
    if (G2.fly) { if (flyT() >= 1) G2.fly = null; else go = true; }
    assemble();
    if (go) requestAnimationFrame(step); else G2.flyLoop = false;
  };
  requestAnimationFrame(step);
}
/** Your card d.i, dropped on the deck: off the board (for everyone), into the deck around the middle. */
function backToDeck(d) {
  metaDone("discard");
  const pl = G2.me.placed[d.i] || {}, k0 = d.k || 1, from = { cx: d.x + (CARD * k0) / 2, cy: d.y + (CARD * k0) / 2, k: k0, rot: d.rot ?? pl.rot ?? 0 };
  delete G2.me.placed[d.i]; G2.flipped.delete(d.i); G2.turns.delete(d.i);
  const left = remaining().filter((x) => x !== d.i), n = left.length;
  const k = backInto(left, d.i, slotOf(d, n));
  G2.me.order = [...left, ...G2.me.order.filter((x) => x in G2.me.placed)];
  G2.fly = { i: d.i, c: cardInstance("fly", d.i), at: performance.now(), k, from, tilts: d.tilts, ...(() => { const r = reachOf(d); return { e0: r.e, v0: [r.dx, r.dy] }; })() };
  flySoon();
}
// ---- selecting: a box drawn round your cards and notes on the board; dragging one of them moves them all.
const SEL_HOLD_MS = 450; // on touch, how long a press on the board waits before it selects instead of panning
const selCount = () => (G2.sel ? G2.sel.cards.size + G2.sel.memos.size : 0);
/** Your cards and notes whose middles are inside the box being drawn (added to the selection with shift). */
function selectIn(d) {
  const x0 = Math.min(d.sx, d.x1), x1 = Math.max(d.sx, d.x1), y0 = Math.min(d.sy, d.y1), y1 = Math.max(d.sy, d.y1), z = S.cam.z;
  const inBox = (wx, wy) => { const sx = (wx - S.cam.x) * z, sy = (wy - S.cam.y) * z; return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1; };
  const cards = new Set(d.base?.cards), memos = new Set(d.base?.memos);
  for (const [i, pl] of Object.entries(G2.me.placed)) if (inBox(pl.x + CARD / 2, pl.y + CARD / 2)) cards.add(Number(i));
  for (const m of myMemos()) if (inBox(m.x + MEMO / 2, m.y + MEMO / 2)) memos.add(m);
  G2.sel = { cards, memos };
}
/** How far a card (i) or note (m) of the selection being dragged has come along with the card in hand. */
function groupShift(i, m) {
  const d = G2.drag, g = d?.kind === "move" && d.moved && d.group;
  if (!g || (i !== null ? !g.cards.includes(i) : !g.memos.includes(m))) return [0, 0];
  const k = d.k || 1;
  return [d.x + (CARD * (k - 1)) / 2 - g.from[0], d.y + (CARD * (k - 1)) / 2 - g.from[1]];
}
/** One of your cards straight back into the deck, somewhere around the middle (no animation). */
function intoDeck(j) {
  delete G2.me.placed[j]; G2.flipped.delete(j); G2.turns.delete(j);
  const left = remaining().filter((x) => x !== j), n = left.length;
  backInto(left, j, Math.min(n, Math.floor(n * (0.35 + Math.random() * 0.3))));
  G2.me.order = [...left, ...G2.me.order.filter((x) => x in G2.me.placed)];
}
// ---- a double-click on the deck: every card out, in an even spread. Cards already on the board take the
// places nearest where they were; the rest come off the deck. Where there's no room for it among other
// people's cards and notes (and your notes), it goes to the nearest place that has room, and the view goes
// with it. Nothing is saved or shared until it's kept: "keep" or "put back" on the deck's last card, any
// other press keeps it, Escape puts it back (the cards that were out back where they were, the rest into the deck).
const GLIDE_MS = 620, SPREAD_STAGGER = 45, SPREAD_FADE_MS = 450;
G2.glides = new Map(); // card → { from: [cx, cy, k, rot], at }: on its way to its place on the board
G2.flies = []; // [{ i, c, from: [cx, cy, k, rot], at }]: put back, on its way into the deck
G2.memoGlides = new Map(); // note → { from: [cx, cy], at }: moving with the cards in a spread (or put back)
function glideSoon() {
  if (G2.glideLoop) return;
  G2.glideLoop = true;
  const step = () => {
    const now = performance.now();
    for (const [i, g] of G2.glides) if (now - g.at >= GLIDE_MS) G2.glides.delete(i);
    for (const [m, g] of G2.memoGlides) if (now - g.at >= GLIDE_MS) G2.memoGlides.delete(m);
    G2.flies = G2.flies.filter((f) => now - f.at < FLY_MS);
    const fade = G2.spread && !G2.spread.waiting && now - G2.spread.kept < SPREAD_FADE_MS;
    if (G2.spread && !G2.spread.waiting && !fade) G2.spread = null;
    const cam = G2.camGlide;
    if (cam) { const t = Math.min(1, (now - cam.at) / GLIDE_MS), e = ease(t); S.cam = camAt([lerp(cam.from[0], cam.to[0], e), lerp(cam.from[1], cam.to[1], e)], cam.fromZ * Math.pow(cam.toZ / cam.fromZ, e)); cameraMoved(); if (t >= 1) G2.camGlide = null; }
    assemble();
    if (G2.glides.size || G2.memoGlides.size || G2.flies.length || fade || G2.camGlide) requestAnimationFrame(step); else G2.glideLoop = false;
  };
  requestAnimationFrame(step);
}
/** How much of "keep" and "put back" shows on the deck's last card: 1 while a spread waits, fading once kept. */
function spreadWordsK() {
  const sp = G2.spread;
  if (!sp) return 0;
  return sp.waiting ? 1 : 1 - ease(Math.min(1, (performance.now() - sp.kept) / SPREAD_FADE_MS));
}
/** The view gliding to a point (board units) at a zoom. */
function glideCam(to, toZ) {
  const z = S.cam.z;
  G2.camGlide = { from: [S.cam.x + W / 2 / z, S.cam.y + H / 2 / z], fromZ: z, to, toZ, at: performance.now() };
  glideSoon();
}
const snapshot = () => ({ placed: JSON.parse(JSON.stringify(G2.me.placed)), order: [...G2.me.order], memos: new Map(myMemos().map((m) => [m, [m.x, m.y]])), cam: { ...S.cam }, at: performance.now() });
/** Whether a screen point is on the deck's place in the corner (with cards in it or not). */
function onDeckSpot(sx, sy) { const p = pileGeom(), [lx, ly] = rotPt(sx, sy, p.cx, p.cy, -p.rot); return Math.abs(lx - p.cx) <= p.s / 2 && Math.abs(ly - p.cy) <= p.s / 2; }
function spreadAll() {
  const all = G2.me.order.slice(), n = all.length;
  if (!n || G2.spread) return;
  // As things were before the double-click's two clicks dealt their cards.
  const before = G2.preDeal && performance.now() - G2.preDeal.at < 900 ? G2.preDeal : snapshot();
  G2.preDeal = null;
  const z = S.cam.z, now = performance.now();
  // Yours already out, cards and notes, stay as you left them (together, if they have to move): [x, y, half-side].
  const out = Object.entries(G2.me.placed).map(([i, p]) => [Number(i), p.x + CARD / 2, p.y + CARD / 2]);
  const notes = myMemos().map((m) => [m, m.x + MEMO / 2, m.y + MEMO / 2]);
  const kept = [...out.map(([, x, y]) => [x, y, CARD / 2]), ...notes.map(([, x, y]) => [x, y, MEMO / 2])];
  const mid = kept.length ? [kept.reduce((a, q) => a + q[0], 0) / kept.length, kept.reduce((a, q) => a + q[1], 0) / kept.length] : [S.cam.x + W / 2 / z, S.cam.y + H / 2 / z];
  // Other people's cards and notes: never covered.
  const theirs = [];
  for (const [, o] of G2.others) { for (const [, x, y] of o.cards || []) theirs.push([x + CARD / 2, y + CARD / 2, CARD / 2]); for (const sh of o.memos || []) theirs.push([sh[0] + MEMO / 2, sh[1] + MEMO / 2, MEMO / 2]); }
  // How far the whole collection reaches from its middle: what's out already, and the new cards round it.
  const reach = Math.max(0, ...kept.map(([x, y, h]) => Math.hypot(x - mid[0], y - mid[1]) + h)) + Math.sqrt(remaining().length) * CARD * 0.75 + CARD;
  const clear = (c) => theirs.every(([x, y, h]) => Math.hypot(x - c[0], y - c[1]) > reach + h);
  // No room among other people's things: everything moves together to the nearest place that has it.
  let at = mid;
  if (!clear(mid)) {
    let best = null;
    for (let r = 1; r <= 80 && !best; r++) for (let k = 0, m = 8 * r; k < m; k++) {
      const t = (k / m) * 2 * Math.PI, c = [mid[0] + Math.cos(t) * r * CARD, mid[1] + Math.sin(t) * r * CARD];
      if (clear(c)) { best = c; break; }
    }
    at = best || mid;
  }
  const dx = at[0] - mid[0], dy = at[1] - mid[1];
  // The deck's cards, one at a time, each at the free spot nearest the middle: a loose round collection,
  // like dominoes on a table, every card in its own place, slightly turned.
  const taken = [...kept.map(([x, y, h]) => [x + dx, y + dy, h]), ...theirs], gap = CARD * 0.1, place = {};
  const free = (x, y) => taken.every(([tx, ty, h]) => Math.abs(tx - x) > CARD / 2 + h + gap || Math.abs(ty - y) > CARD / 2 + h + gap);
  const spot = () => {
    const turn = Math.random() * 2 * Math.PI;
    for (let r = 0; r <= 200; r++) {
      const rad = r * CARD * 0.18, m = Math.max(1, Math.round((2 * Math.PI * rad) / (CARD * 0.25)));
      for (let k = 0; k < m; k++) {
        const t = turn + (k / m) * 2 * Math.PI, x = at[0] + Math.cos(t) * rad + (Math.random() - 0.5) * CARD * 0.08, y = at[1] + Math.sin(t) * rad + (Math.random() - 0.5) * CARD * 0.08;
        if (free(x, y)) return [x, y];
      }
    }
    return [at[0], at[1]];
  };
  const deck = remaining();
  for (const i of deck) { const c = spot(); place[i] = c; taken.push([c[0], c[1], CARD / 2]); }
  // Off they go: what was out glides over (if it moved), the deck's deal out one after another.
  const p = pileGeom(), [px, py] = sw2w(p.cx, p.cy), pk = p.s / CARD / z;
  let top = topZ();
  if (dx || dy) {
    for (const [i, x, y] of out) { const pl = G2.me.placed[i]; G2.glides.set(i, { from: [x, y, 1, pl.rot || 0], at: now }); pl.x = Math.round(pl.x + dx); pl.y = Math.round(pl.y + dy); }
    for (const [m, x, y] of notes) { G2.memoGlides.set(m, { from: [x, y], at: now }); m.x = Math.round(m.x + dx); m.y = Math.round(m.y + dy); }
  }
  deck.forEach((i, j) => { const [cx, cy] = place[i]; G2.me.placed[i] = { x: Math.round(cx - CARD / 2), y: Math.round(cy - CARD / 2), rot: TILT(), z: top++ }; G2.glides.set(i, { from: [px, py, pk, p.rot], at: now + j * SPREAD_STAGGER }); });
  G2.deal = null; G2.sel = null; G2.turns.clear();
  G2.spread = { waiting: true, before };
  metaDone("pile");
  // The view takes in the whole collection.
  const pts = [...Object.values(G2.me.placed).map((q) => [q.x + CARD / 2, q.y + CARD / 2, CARD / 2]), ...myMemos().map((m) => [m.x + MEMO / 2, m.y + MEMO / 2, MEMO / 2])];
  const x0 = Math.min(...pts.map((q) => q[0] - q[2])), x1 = Math.max(...pts.map((q) => q[0] + q[2])), y0 = Math.min(...pts.map((q) => q[1] - q[2])), y1 = Math.max(...pts.map((q) => q[1] + q[2]));
  glideCam([(x0 + x1) / 2, (y0 + y1) / 2], Math.max(0.02, Math.min(startZoom(), W / (x1 - x0 + 2 * CARD), H / (y1 - y0 + 2.5 * CARD))));
  glideSoon();
}
/** The spread kept: saved, and shared with the room. */
function keepSpread() {
  if (!G2.spread?.waiting) return;
  G2.spread.waiting = false; G2.spread.kept = performance.now();
  save(); share(); glideSoon();
}
/** The spread undone: the cards that were out back where they were, the rest into the deck, the view back. */
function putBackSpread() {
  const sp = G2.spread;
  if (!sp?.waiting) return;
  const b = sp.before, now = performance.now(), z = S.cam.z;
  let j = 0;
  for (const [key, pl] of Object.entries(G2.me.placed)) {
    const i = Number(key), was = b.placed[key];
    if (was) { G2.glides.set(i, { from: [pl.x + CARD / 2, pl.y + CARD / 2, 1, pl.rot || 0], at: now }); G2.me.placed[key] = { ...was }; continue; }
    G2.flies.push({ i, c: cardInstance("fly", i), from: [pl.x + CARD / 2, pl.y + CARD / 2, 1, pl.rot || 0], at: now + j++ * SPREAD_STAGGER });
    delete G2.me.placed[key]; G2.flipped.delete(i);
  }
  for (const [m, [x, y]] of b.memos || []) if (m.x !== x || m.y !== y) { G2.memoGlides.set(m, { from: [m.x + MEMO / 2, m.y + MEMO / 2], at: now }); m.x = x; m.y = y; }
  G2.me.order = b.order.slice();
  G2.spread = null;
  glideCam([b.cam.x + W / 2 / b.cam.z, b.cam.y + H / 2 / b.cam.z], b.cam.z);
  save(); share();
}
// ---- a click on the deck: the card is dealt out to a free spot nearby, between the deck and the middle.
const DEAL_MS = 520;
function dealSoon() {
  requestAnimationFrame(() => { if (!G2.deal) return; if (performance.now() - G2.deal.at >= DEAL_MS) G2.deal = null; assemble(); if (G2.deal) dealSoon(); });
}
/** A free spot for a dealt card, near a point on screen (default: between the deck and the middle). */
function dealSpot(near) {
  const p = pileGeom(), z = S.cam.z, [tx, ty] = toWorld(...(near || [lerp(p.cx, W / 2, 0.5), lerp(p.cy, H / 2, 0.5)]));
  const taken = Object.entries(G2.me.placed).map(([, q]) => [q.x + CARD / 2, q.y + CARD / 2]);
  for (const [, o] of G2.others) for (const [, x, y] of o.cards || []) taken.push([x + CARD / 2, y + CARD / 2]);
  const m = 0.6 * CARD * z, onScreen = (x, y) => { const sx = (x - S.cam.x) * z, sy = (y - S.cam.y) * z; return sx > m && sx < W - m && sy > m && sy < H - m; };
  // Clear of the cards on the board, and of the deck in the corner.
  const clearOfDeck = (x, y) => Math.hypot((x - S.cam.x) * z - p.cx, (y - S.cam.y) * z - p.cy) > (p.s + CARD * z) * 0.55;
  const free = (x, y) => clearOfDeck(x, y) && taken.every(([a, b]) => Math.hypot(a - x, b - y) > 1.05 * CARD);
  for (let r = 0; r <= 8; r++) {
    const n = Math.max(1, 8 * r);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 2 * Math.PI, x = tx + Math.cos(a) * r * 0.5 * CARD, y = ty + Math.sin(a) * r * 0.5 * CARD;
      if (free(x, y) && (onScreen(x, y) || r > 6)) return [x, y];
    }
  }
  return [tx, ty];
}
// ---- note cards: a note you write on and put on the board. Yours shows your words; everyone else sees
// only lines where the words are (the room gets each line's length, never the text). Kept in your browser.
// Taken off the pad by the help button; thrown away by dragging it back there.
const MEMO = 216, MEMO_PAD = 20, MEMO_MAX = 30, MEMO_CHARS = 280, MEMO_SIZES = [40, 12];
const MEMO_W = MEMO - 2 * MEMO_PAD;
/** The notes pile, on screen: a small deck of blank notes right of the help button, a little lower and
 *  running off the bottom of the screen; s is a note's side in it. */
function padGeom() { const h = helpGeom(), u = h.u, s = 104 * CORNER_K * u; return { u, cx: h.cx + 0.35 * h.r + s / 2, cy: H - 26 * CORNER_K * u, r: s * 0.6, s, rot: 8 }; } // its left edge under the button
function onPad(sx, sy) { if (!memoTime()) return false; const p = padGeom(), [lx, ly] = rotPt(sx, sy, p.cx, p.cy, -p.rot); return Math.abs(lx - p.cx) <= p.s * 0.55 && Math.abs(ly - p.cy) <= p.s * 0.55; }
const MEMO_ALIGN = ["left", "center", "right"];
const PAD_UNDER = [[6, 2, -5], [-6, -4, 3]]; // the notes under the top one: offset (screen units) and turn
/** The notes pile: black notes, the top one with "T" and a caret on it, reaching out for a note held near. */
function padArt() {
  const q = padGeom(), u = q.u, R = padReach(), s = q.s, qq = (v) => Math.round(v * 100) / 100, items = [];
  const note = (cx, cy, rot) => {
    const box = { x: qq(cx - s / 2), y: qq(cy - s / 2), w: qq(s), h: qq(s), rotate: qq(rot) }, m = 3 * u;
    items.push({ type: "rect", x: box.x - m, y: box.y - m, w: box.w + 2 * m, h: box.h + 2 * m, rotate: box.rotate, corner: 7 * u, swatch: "paper", knockout: true });
    items.push({ type: "rect", ...box, corner: 5 * u, inks: { 0: 1 } });
    items.push({ type: "rect", x: box.x + 3 * u, y: box.y + 3 * u, w: box.w - 6 * u, h: box.h - 6 * u, rotate: box.rotate, corner: 3 * u, stroke: 1.1 * u, swatch: "paper", knockout: true });
  };
  PAD_UNDER.forEach(([dx, dy, t], j) => note(q.cx + dx * u + R.dx * 0.15, q.cy + dy * u + R.dy * 0.15, q.rot + t + (R.tilts[j + 1] || 0) * R.e * 0.4));
  const cx = q.cx + R.dx, cy = q.cy + R.dy - 0.12 * s * R.e, rot = q.rot + (R.tilts[0] || 0) * R.e;
  note(cx, cy, rot);
  // "T" and a caret beside it, in paper, a little above the middle (the bottom runs off the screen).
  const [tx, ty] = rotPt(cx - s * 0.07, cy - s * 0.1, cx, cy, rot), [kx, ky] = rotPt(cx + s * 0.15, cy - s * 0.1, cx, cy, rot);
  items.push({ type: "text", x: qq(tx - s / 2), y: qq(ty - s / 2), w: qq(s), h: qq(s), rotate: qq(rot), text: "T", font: "Sato", weight: 700, size: qq(s * 0.36), inset: 0, align: "center", verticalAlign: "middle", wrap: false, swatch: "paper", knockout: true });
  items.push({ type: "rect", x: qq(kx - 0.9 * u), y: qq(ky - s * 0.19), w: qq(1.8 * u), h: qq(s * 0.38), rotate: qq(rot), swatch: "paper", knockout: true });
  return { ...ARTWORK, items };
}
/** Notes are made and thrown away on the board, not on the landing or at the end. */
const memoTime = () => G2.introTo < 0.5 && G2.intro < 0.5 && !G2.finish;
const memoReachR = () => padGeom().r + 200 * screenUnit();
/** A note's words set as large as they fit (MEMO_SIZES, down by 2s): { size, lines: [{ text, x, y, width }] }. */
const MEMO_FIT = new Map();
function memoFit(text) {
  const t = text || "";
  if (MEMO_FIT.has(t)) return MEMO_FIT.get(t);
  let fit = { size: MEMO_SIZES[0], lines: [], text: t };
  if (t && AB.art?.layoutText) {
    for (let size = MEMO_SIZES[0]; size >= MEMO_SIZES[1]; size -= 2) {
      // From MEMO_BREAK down, a word too long for the note is broken across lines rather than shrunk further.
      const set = size <= MEMO_BREAK ? breakLong(t, size) : t, lines = AB.art.layoutText(memoText(set, size)) || [];
      fit = { size, lines, text: set };
      // Fits when every line is within the width and all the lines within the height.
      if (lines.length * size * 1.25 <= MEMO - 2 * MEMO_PAD && lines.every((l) => l.width <= MEMO_W + 0.5)) break;
    }
    if (MEMO_FIT.size > 200) MEMO_FIT.clear();
    MEMO_FIT.set(t, fit);
  }
  return fit;
}
const MEMO_BREAK = 22;
/** The words of t wider than a note at this size, broken into pieces that fit, one per line. */
function breakLong(t, size) {
  const width = (str) => AB.art.layoutText({ ...memoText(str, size), w: 1e5, wrap: false })?.[0]?.width ?? 0;
  return t.replace(/\S+/g, (w) => {
    if (width(w) <= MEMO_W) return w;
    const out = [];
    let rest = w;
    while (rest) { let n = 1; while (n < rest.length && width(rest.slice(0, n + 1)) <= MEMO_W) n++; out.push(rest.slice(0, n)); rest = rest.slice(n); }
    return out.join("\n");
  });
}
/** Where each laid-out line of a note starts and ends in its text as set (memoFit's text, with the breaks
 *  inside long words), and which index of that text each index of the note's own text is. */
function memoLines(text) {
  const f = memoFit(text), set = f.text, spans = [];
  let idx = 0;
  f.lines.forEach((l, li) => {
    if (li) { if (set[idx] === "\n") idx++; else while (idx < set.length && /[^\S\n]/.test(set[idx])) idx++; }
    spans.push([idx, idx + l.text.length]); idx += l.text.length;
  });
  const to = [], from = [];
  for (let i = 0, j = 0; i <= text.length; i++, j++) {
    while (j < set.length && set[j] === "\n" && text[i] !== "\n") { from[j] = i; j++; } // a break added inside a long word
    to[i] = j; from[j] = i;
  }
  return { f, set, spans, to, from };
}
const memoWidth = (t, size) => (t ? AB.art.layoutText({ ...memoText(t, size), w: 1e5, wrap: false })?.[0]?.width ?? 0 : 0);
/** The caret at index i of a note's text: its line and how far along it. */
function memoCaretAt(text, i) {
  if (!text || !AB.art?.layoutText) return { li: 0, x: 0 };
  const { f, set, spans, to } = memoLines(text), j = to[Math.min(i, text.length)] ?? set.length;
  let li = 0;
  spans.forEach(([a], k) => { if (a <= j) li = k; });
  const [a, b] = spans[li] || [0, 0];
  return { li, x: memoWidth(set.slice(a, Math.min(j, b)), f.size) };
}
/** Up or down a line in a note: the index nearest the same distance along the line above or below, or null. */
function memoCaretLine(text, i, dir) {
  if (!text || !AB.art?.layoutText) return null;
  const at = memoCaretAt(text, i), { f, set, spans, from } = memoLines(text), span = spans[at.li + dir];
  if (!span) return dir < 0 ? 0 : text.length;
  const [a, b] = span;
  let best = a, d = Infinity;
  for (let j = a; j <= b; j++) { const e = Math.abs(memoWidth(set.slice(a, j), f.size) - at.x); if (e < d) { d = e; best = j; } }
  return from[best] ?? text.length;
}
const memoText = (text, size) => ({ type: "text", x: MEMO_PAD, y: MEMO_PAD, w: MEMO_W, h: MEMO - 2 * MEMO_PAD, text, font: "Sato", weight: 400, size, lineHeight: 1.25, inset: 0, inks: { 0: 1 } });
/** What the room gets for one of your notes: place, turn, type size and each line's length (0–1 of the width). */
function memoShape(m) { const f = memoFit(m.text); return [r1(m.x), r1(m.y), r1(m.rot || 0), f.size, f.lines.slice(0, 16).map((l) => Math.round(Math.min(1, l.width / MEMO_W) * 100) / 100), m.align || 0]; }
/** A note's artwork, MEMO units square: paper, its edge, and your words (with a caret while you write) or,
 *  for someone else's, a line where each of their lines is. */
function memoArt(mine, text, shape, ink, caret, align = 0) {
  // Black stock with a paper line just inside its edge (like the instruction cards); words in paper.
  const items = [{ type: "rect", x: 0, y: 0, w: MEMO, h: MEMO, corner: 6, inks: { 0: ink } }, { type: "rect", x: 4, y: 4, w: MEMO - 8, h: MEMO - 8, corner: 3, stroke: 1.5, swatch: "paper", knockout: true }];
  const lh = (size) => size * 1.25, H = MEMO - 2 * MEMO_PAD;
  // Where a line of this width starts, and the first line's top, set in the middle.
  const lineX = (w) => MEMO_PAD + [0, (MEMO_W - w) / 2, MEMO_W - w][align];
  const top = (n, size) => MEMO_PAD + (H - n * lh(size)) / 2;
  if (mine) {
    const f = memoFit(text), nl = text.endsWith("\n"), n = Math.max(1, f.lines.length + (nl ? 1 : 0));
    if (text) items.push({ ...memoText(f.text, f.size), align: MEMO_ALIGN[align], verticalAlign: "middle", swatch: "paper", knockout: true, inks: undefined });
    if (caret !== false && caret != null) {
      const size = f.size, at = memoCaretAt(text, caret === true ? text.length : caret), ln = Math.max(1, f.lines.length);
      const w = f.lines[at.li]?.width ?? 0;
      items.push({ type: "rect", x: lineX(w) + at.x + 1, y: top(ln, size) + at.li * lh(size) + size * 0.12, w: 2, h: size * 1.05, swatch: "paper", knockout: true });
    }
  } else {
    const [, , , size, lines] = shape;
    lines.forEach((w, i) => { if (w > 0) items.push({ type: "rect", x: lineX(w * MEMO_W), y: top(lines.length, size) + i * lh(size) + size * 0.42, w: w * MEMO_W, h: size * 0.38, corner: size * 0.19, swatch: "paper", knockout: true }); });
  }
  return { ...ARTWORK, items: [{ type: "frame", w: MEMO, h: MEMO, corner: 6, clip: true, items }] };
}
/** A note on the board: no objects of its own in the scene, only a stand-in that keeps its place in the drawing order. */
G2.memoInst = new Map();
function memoInstance(key) {
  let c = G2.memoInst.get(key);
  if (!c) { c = { key, memo: true, proxy: make({ t: "rect", x: 0, y: 0, w: 1, h: 1, noClip: true }) }; c.all = [c.proxy]; AB.owner?.set(c.proxy, c); G2.memoInst.set(key, c); }
  return c;
}
function placeMemo(c, cx, cy, s, rot) { c.box = { cx, cy, s, rot }; return c; }
const myMemos = () => (G2.me.memos ||= []);
function memoAt(wx, wy) {
  const ms = myMemos().slice().sort((a, b) => (b.z || 0) - (a.z || 0));
  for (const m of ms) if (G2.drag?.m !== m && inCard({ cx: m.x + MEMO / 2, cy: m.y + MEMO / 2, s: MEMO, rot: m.rot || 0 }, wx, wy)) return m;
  return null;
}
/** A note in hand near the pad: it takes the pad's size and turn, and the pad reaches out for it. */
function memoNearPad(d, sx, sy) {
  const p = padGeom(), r = Math.hypot(sx - p.cx, sy - p.cy), R = memoReachR();
  if (r > R) d.left = true;
  d.close = clamp01(1 - r / R); d.toCard = [sx - p.cx, sy - p.cy];
  const hold = d.left && r < R ? 1 : 0;
  if (hold !== d.hold || (hold === 0 && d.on > 0)) { d.hold = hold; reachSoon(d); }
  return d.left ? ease(clamp01(1 - (r - p.r) / (200 * screenUnit()))) : 1 - ease(clamp01(r / (200 * screenUnit())));
}
/** The pad's sheets lifting toward a note held near it (reachOf), or settling after one went in. */
function padReach() {
  const F = G2.memoFly, d = G2.drag?.kind?.startsWith("memo") && (G2.drag.hold > 0 || G2.drag.on > 0) ? G2.drag : null;
  if (F) { const r = 1 - easeOut(Math.min(1, (performance.now() - F.at) / FLY_MS)); return { e: F.e0 * r, dx: F.v0[0] * r, dy: F.v0[1] * r, tilts: F.tilts }; }
  if (d) return { ...reachOf(d), tilts: d.tilts };
  return { e: 0, dx: 0, dy: 0, tilts: [] };
}
/** A note let go over the pad goes "poof" where it is: it shrinks away with a little twist (gone by
 *  POOF_GONE of the way), while puffs of ink burst out from it and dissolve (poofArt). On screen. */
const POOF_GONE = 0.42;
function memoFlyPose() {
  const F = G2.memoFly, t = Math.min(1, (performance.now() - F.at) / FLY_MS / POOF_GONE), k = t * t;
  return { sx: F.from.sx, sy: F.from.sy, ss: F.from.ss * (1 - 0.92 * k), rot: F.from.rot + 14 * k, gone: t >= 1 };
}
/** The poof: a little cloud where the note was, paper puffs with one black outline round them all
 *  (every outline first, then every paper fill, so only the cloud's edge shows). The puffs swell out over
 *  the note as it goes, then shrink away to nothing. Its shape comes from F.seed: each poof is its own. */
function poofArt(F) {
  const t = Math.min(1, (performance.now() - F.at) / FLY_MS), s = F.from.ss, q = (v) => Math.round(v * 100) / 100;
  const rnd = (i) => { const r = Math.sin(F.seed * 9.7 + i * 12.9898) * 43758.5453; return r - Math.floor(r); };
  const grow = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.7), out = easeOut(t), w = Math.max(1.5, 3.2 * screenUnit());
  const puffs = [];
  for (let i = 0; i < 8; i++) { // round the edge, drifting out
    const a = ((i + rnd(i) * 0.5) / 8) * Math.PI * 2, dist = s * (0.16 + 0.22 * out), d = s * (0.26 + 0.12 * rnd(i + 20)) * grow;
    puffs.push([F.from.sx + Math.cos(a) * dist, F.from.sy + Math.sin(a) * dist, d]);
  }
  for (let i = 0; i < 3; i++) { // and the middle
    const a = (i / 3) * Math.PI * 2 + rnd(i + 40) * 2, dist = s * 0.08, d = s * (0.4 + 0.1 * rnd(i + 50)) * grow;
    puffs.push([F.from.sx + Math.cos(a) * dist, F.from.sy + Math.sin(a) * dist, d]);
  }
  const shown = puffs.filter(([, , d]) => d > 1);
  const ring = shown.map(([x, y, d]) => ({ type: "ellipse", x: q(x - d / 2 - w), y: q(y - d / 2 - w), w: q(d + 2 * w), h: q(d + 2 * w), inks: { 0: 1 } }));
  const fill = shown.map(([x, y, d]) => ({ type: "ellipse", x: q(x - d / 2), y: q(y - d / 2), w: q(d), h: q(d), swatch: "paper", knockout: true }));
  return roundArt({ ...ARTWORK, items: [...ring, ...fill] });
}
function memoFlySoon() {
  const step = () => { if (!G2.memoFly) return; if (performance.now() - G2.memoFly.at >= FLY_MS) G2.memoFly = null; assemble(); if (G2.memoFly) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
/** Your note, let go near the pad: it goes in, and it's gone. */
function memoAway(d) {
  metaDone("memo");
  const z = S.cam.z, r = reachOf(d);
  G2.memoFly = { from: { sx: (d.cx - S.cam.x) * z, sy: (d.cy - S.cam.y) * z, ss: d.ss, rot: d.rot }, at: performance.now(), e0: r.e, v0: [r.dx, r.dy], tilts: d.tilts, text: d.m.text, align: d.m.align, seed: Math.random() * 100 };
  G2.me.memos = myMemos().filter((m) => m !== d.m);
  if (G2.edit === d.m) G2.edit = null;
  save(); share(); memoFlySoon();
}
// Writing: a hidden text field over the note takes the typing (and brings up a phone's keyboard).
let memoInput = null;
function editMemo(m) {
  if (!memoInput) {
    memoInput = document.createElement("textarea");
    memoInput.setAttribute("aria-label", i18n.t("note"));
    memoInput.maxLength = MEMO_CHARS;
    Object.assign(memoInput.style, { position: "fixed", opacity: "0", fontSize: "16px", width: "1px", height: "1px", border: "0", padding: "0", resize: "none", zIndex: "-1" });
    document.body.append(memoInput);
    memoInput.addEventListener("input", () => { if (!G2.edit) return; G2.edit.text = memoInput.value.slice(0, MEMO_CHARS); memoCaretMoved(); assemble(); save(); share(); });
    // The caret follows the cursor (arrows, Home, End…); up and down go by the note's own lines.
    for (const ev of ["keyup", "select", "pointerup"]) memoInput.addEventListener(ev, memoCaretMoved);
    document.addEventListener("selectionchange", () => { if (document.activeElement === memoInput) memoCaretMoved(); });
    memoInput.addEventListener("blur", () => { if (G2.edit) doneMemo(); });
  }
  G2.edit = m;
  const z = S.cam.z;
  Object.assign(memoInput.style, { left: (m.x - S.cam.x) * z + "px", top: (m.y - S.cam.y) * z + "px" });
  memoInput.value = m.text || "";
  memoInput.focus({ preventScroll: true });
  memoInput.setSelectionRange(memoInput.value.length, memoInput.value.length);
  G2.memoCaret = memoInput.value.length;
  assemble();
}
/** Up and down while writing: by the note's own lines (the hidden field's are not the note's). */
function memoArrow(e) {
  if (!G2.edit || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
  const i = memoCaretLine(G2.edit.text || "", memoInput.selectionStart, e.key === "ArrowUp" ? -1 : 1);
  if (i == null) return;
  e.preventDefault(); memoInput.setSelectionRange(i, i); memoCaretMoved();
}
/** The cursor in the hidden field moved: the caret on the note goes with it. */
function memoCaretMoved() {
  if (!G2.edit || !memoInput) return;
  const i = memoInput.selectionEnd;
  if (G2.memoCaret !== i) { G2.memoCaret = i; assemble(); }
}
/** Done writing: an empty note goes away. */
function doneMemo() {
  const m = G2.edit;
  if (!m) return;
  G2.edit = null;
  if (memoInput && document.activeElement === memoInput) memoInput.blur();
  if (!(m.text || "").trim()) G2.me.memos = myMemos().filter((x) => x !== m);
  assemble(); save(); share();
}
// ---- landing on the board: the first card off the deck each visit starts the view far out over the room;
// once the black is half gone, it flies in to where you'll start: your own cards if you have some here,
// else the middle, or, if others are busy there, the nearest free spot by them.
const LAND_MS = 900;
/** Where your view starts: a board point. Your own cards if you have some here; else a spot whose view's
 *  middle (the middle 60% of the screen, at the starting zoom) has none of anyone's cards: the middle of the
 *  board if it's clear, else the clear spot nearest everyone's cards, so they're at the edges of your view. */
function landSpot() {
  const mine = Object.values(G2.me.placed);
  if (mine.length) return [mine.reduce((a, p) => a + p.x, 0) / mine.length + CARD / 2, mine.reduce((a, p) => a + p.y, 0) / mine.length + CARD / 2];
  const theirs = [];
  for (const [, o] of G2.others) for (const [, x, y] of o.cards || []) theirs.push([x + CARD / 2, y + CARD / 2]);
  if (!theirs.length) return [0, 0];
  const z = startZoom(), hw = (0.3 * W) / z + CARD / 2, hh = (0.3 * H) / z + CARD / 2; // a card's centre this near: it's in the middle
  const inMiddle = (q) => theirs.filter((t) => Math.abs(t[0] - q[0]) < hw && Math.abs(t[1] - q[1]) < hh).length;
  if (!inMiddle([0, 0])) return [0, 0];
  const mid = [theirs.reduce((a, t) => a + t[0], 0) / theirs.length, theirs.reduce((a, t) => a + t[1], 0) / theirs.length];
  const near = (q) => Math.min(...theirs.map((t) => Math.hypot(t[0] - q[0], t[1] - q[1])));
  // Outward from the activity's middle, half a card at a time: the clear spots of the first ring that has one;
  // of those, the one nearest someone's card.
  let best = null, fewest = Infinity;
  for (let r = 1; r < 80; r++) {
    const n = Math.max(8, Math.round(2 * Math.PI * r)), clear = [];
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n, q = [mid[0] + Math.cos(a) * r * CARD / 2, mid[1] + Math.sin(a) * r * CARD / 2], c = inMiddle(q);
      if (!c) clear.push(q); else if (c < fewest) { fewest = c; best = q; }
    }
    if (clear.length) return clear.sort((a, b) => near(a) - near(b))[0];
  }
  return best ?? [0, 0];
}
const camAt = (c, z) => ({ z, x: c[0] - W / 2 / z, y: c[1] - H / 2 / z });
/** Sets the view far out (behind the full black) and the flight in. */
/** The instruction pile's cards: the cover, the deck's own instruction cards, then the built-in ones in the
 *  interface's language. Again when the language changes (the cards keep their places if there are as many). */
function buildIns(deck) {
  const own = deck.instructions.filter((c) => !instructionCards.isStandard(c)); // a copy of a built-in card shows once
  const built = [...own, ...instructionCards.STANDARD].map((c, n) => instructionArt(c, n + 1));
  const cover = deck.cover ? [{ art: deck.cover, tips: [], links: [] }] : [];
  AB.coverJ = cover.length ? 0 : -1;
  AB.firstInsJ = built.length ? cover.length : -1; // the first instruction card
  AB.firstStdJ = instructionCards.STANDARD.length ? cover.length + own.length : -1; // the first built-in card
  AB.insTips = [...cover, ...built].map((b) => b.tips);
  AB.insLinks = [...cover, ...built].map((b) => b.links);
  AB.ins = [...cover, ...built].map((b) => riso.artwork.parse(insStock(b.art)).artwork);
  if (G2.note?.j >= 0) { G2.note.j = AB.ins.length; if (G2.note.c) G2.note.c.j = G2.note.j; AB.ins.push(null); AB.insTips.push([]); AB.insLinks.push([]); noticeArt(); } // the notice, taken onto the pile, stays on it
  AB.insV = (AB.insV || 0) + 1; // placed afresh
  const tilt = [1.5, -2, 3, -1, 2.5, -3, 1, -2.5];
  // drawn bottom to top; the cards keep their places if there are as many; the notice's slot isn't a card
  const real = AB.ins.flatMap((a, j) => (a ? [j] : []));
  if (G2.ins?.filter((c) => !c.note).length !== real.length) {
    G2.ins = real.map((j) => ({ j, x: 0, y: 0, rot: tilt[j % tilt.length], home: true })).reverse();
    if (G2.note?.c) G2.ins.push(G2.note.c); // the notice, if taken, stays on top
  }
}
function beginLanding() {
  const to = landSpot(), zT = startZoom();
  // Far enough out to see everyone's cards and the spot, at most half the starting zoom.
  const pts = [to];
  for (const [, o] of G2.others) for (const [, x, y] of o.cards || []) pts.push([x + CARD / 2, y + CARD / 2]);
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), mid = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const fit = Math.min(W / (Math.max(...xs) - Math.min(...xs) + 4 * CARD), H / (Math.max(...ys) - Math.min(...ys) + 4 * CARD));
  G2.land = { from: camAt(mid, Math.min(zT * 0.5, fit)), to: camAt(to, zT), toC: to, fromC: mid, at: null };
  S.cam = { ...G2.land.from }; cameraMoved();
  landSoon();
}
function landSoon() {
  requestAnimationFrame(() => {
    const L = G2.land;
    if (!L) return;
    if (G2.introTo > 0.5 && !G2.drag) { G2.land = null; return; } // the card went back onto the deck: next time, again
    if (L.at === null && G2.intro <= 0.5) L.at = performance.now();
    if (L.at !== null) {
      const t = Math.min(1, (performance.now() - L.at) / LAND_MS), e = ease(t);
      const z = L.from.z * Math.pow(L.to.z / L.from.z, e), c = [lerp(L.fromC[0], L.toC[0], e), lerp(L.fromC[1], L.toC[1], e)];
      S.cam = camAt(c, z);
      if (t >= 1) { G2.land = null; G2.landed = true; }
      cameraMoved();
      if (G2.drag?.kind === "new" && G2.drag.last) dragTo(...G2.drag.last); // the card in hand stays under the pointer
    }
    if (G2.land) landSoon();
  });
}
function animate() {
  if (animating) return;
  animating = true;
  const step = () => {
    const d = G2.introTo - G2.intro;
    G2.intro = Math.abs(d) < 0.01 ? G2.introTo : G2.intro + d * 0.14;
    const e = G2.deckUpTo - G2.deckUp;
    G2.deckUp = Math.abs(e) < 0.01 ? G2.deckUpTo : G2.deckUp + e * 0.2;
    const eu = endUpTo() - G2.endUp;
    G2.endUp = Math.abs(eu) < 0.01 ? endUpTo() : G2.endUp + eu * 0.2;
    let fading = false;
    for (const h of META) {
      const f = G2.metaFade.get(h.key) ?? (h.after ? 1 : 0), to = G2.metaGone.has(h.key) || (h.after && !G2.metaShown.has(h.key)) ? 1 : 0;
      if (f !== to) { G2.metaFade.set(h.key, to > f ? Math.min(1, f + 0.035) : Math.max(0, f - 0.035)); fading = true; }
    }
    const N = G2.note, o = N.outTo - N.out;
    N.out = Math.abs(o) < 0.01 ? N.outTo : N.out + o * 0.25;
    if (N.glide) { // a click put the notice on the pile: it glides there
      const g = N.glide; g.t = Math.min(1, g.t + 0.06); const k = ease(g.t);
      N.c.x = lerp(g.x0, g.x1, k); N.c.y = lerp(g.y0, g.y1, k); N.c.rot = lerp(g.r0, g.r1, k);
      if (g.t >= 1) N.glide = null;
    }
    assemble();
    if (G2.intro !== G2.introTo || G2.deckUp !== G2.deckUpTo || (pileEmpty() && G2.endUp !== endUpTo()) || N.out !== N.outTo || N.glide || fading) requestAnimationFrame(step); else animating = false;
  };
  requestAnimationFrame(step);
}
{
  // The pinned parts follow the view: re-laid whenever the camera or the window changes.
  const base = cameraMoved;
  cameraMoved = function () { base(); if (G2.deck) assemble(); };
  // A camera flight moves the view without cameraMoved: keep the pinned parts with it.
  const baseStep = stepAnim;
  stepAnim = function () { baseStep(); if (G2.deck) { index = null; layoutHUD(); const keep = S.objects.filter((o) => !G2.hudSet?.has(o)); S.objects = keep; assemble(); } };
  addEventListener("resize", () => { if (G2.deck) assemble(); });
}

// ---- the camera stays on the board ---------------------------------------------------------------

// The press only prints within ±ORIGIN board units, and the pinned layers (pile, help button,
// instructions) sit at the window's edges. So the whole window must stay inside the board: zoom out
// only until it fits, and pan only to the board's edge (#22).
{
  const base = cameraMoved;
  cameraMoved = function () {
    if (PRESET === "play") {
      const lim = ORIGIN * 0.95, c = S.cam;
      const zMin = Math.max(W, H) / (2 * lim);
      if (c.z < zMin) { const mx = c.x + W / 2 / c.z, my = c.y + H / 2 / c.z; c.z = zMin; c.x = mx - W / 2 / c.z; c.y = my - H / 2 / c.z; }
      c.x = Math.min(lim - W / c.z, Math.max(-lim, c.x));
      c.y = Math.min(lim - H / c.z, Math.max(-lim, c.y));
    }
    base();
  };
}

// ---- boil: the print shimmers, a new pull several times a second --------------------------------

// The room's boil is on/off at full strength. The game has levels, set by cards.json's
// press.boil ("off", "subtle", "full", or true = "full") and, for trying them, by ?boil= in the URL.
const BOIL = {
  off: null,
  // A new pull 8 times a second: the passes barely wobble (a fifth of full), and the texture
  // (pinholes, streaks, drift) moves at about a tenth.
  subtle: (press) => ({ rate: 8, registration: press.registrationDefault * 0.2, pinholes: 0.12, streaks: 0.1, drift: 0.1, mottle: 0 }),
  full: (press) => ({ rate: 12, registration: press.registrationDefault }),
};
function boilLevel(fromDeck) {
  let q = null;
  try { q = new URLSearchParams(location.search).get("boil"); } catch {}
  const v = q ?? (fromDeck === true ? "full" : fromDeck || "off");
  return v in BOIL ? v : "off";
}
{
  // The deck's boil level, set on the press whenever the view changes. Edges, tooth and the paper's
  // texture stay still (no tiny boil to make them boil "by nothing": it cost about 3x the print time).
  const base = applyCamera;
  applyCamera = function () {
    base();
    if (!DOTS_ON_SCREEN && press.display.zoomedOut !== "coarsen") press.display.zoomedOut = "coarsen"; // zoomed out: a coarser ruling
    // The side build: the paper's and the ink's grain held still on the screen and sized by the zoom.
    if (window.RISO_RUNS && press.display.texture !== "canvas") press.display.texture = "canvas";
    if (PRESET !== "play" || !S.press.boil || !BOIL[G2.boil]) return;
    press.boil = BOIL[G2.boil](press);
  };
}

/**
 * Boiling redraws every frame, which competes with loading (fonts, and drawing every card the
 * first time). So the boil waits until the fonts are in and everything on screen is drawn, and
 * stays drawn for a moment; then it starts. Gives up waiting after 6 s.
 */
function boilWhenSettled() {
  if (G2.boil === "off") return;
  const t0 = performance.now();
  let calm = 0;
  const tick = () => {
    const ready = document.fonts?.status !== "loading" && atlas.settled;
    calm = ready ? calm + 1 : 0;
    if ((calm >= 4 && performance.now() - t0 > 800) || performance.now() - t0 > 6000) {
      S.press.boil = true; // the room keeps drawing frames while this is on
      requestRender();
      return;
    }
    setTimeout(tick, 100);
  };
  tick();
}

// ---- the overlay: cursors and halos in each player's ink -----------------------------------------

{
  const base = drawOverlay;
  drawOverlay = function () {
    base();
    if (PRESET !== "play" || !G2.deck) return;
    const c = octx, z = S.cam.z;
    c.save();
    // Halos and cursors stay off the pile and the help button, and fade with the instructions.
    c.globalAlpha = 1 - ease(G2.intro);
    if (c.globalAlpha < 0.02) { c.restore(); return; }
    const p = pileGeom(), h = helpGeom();
    c.beginPath(); c.rect(0, 0, W, H);
    c.save(); c.translate(p.cx, p.cy); c.rotate(p.rot * D2R);
    const ps = p.s / 2 + 6, corner = new DOMMatrix().translate(p.cx, p.cy).rotate(p.rot);
    c.restore();
    const pts = [[-ps, -ps], [ps, -ps], [ps, ps], [-ps, ps]].map(([x, y]) => corner.transformPoint({ x, y }));
    c.moveTo(pts[0].x, pts[0].y); for (const q of pts.slice(1)) c.lineTo(q.x, q.y); c.closePath();
    c.moveTo(h.cx + h.r + 4, h.cy); c.arc(h.cx, h.cy, h.r + 4, 0, Math.PI * 2);
    if (G2.finish) { const u = screenUnit(); c.rect(40 * u, 40 * u, 520 * u, reflectH() * u); }
    c.clip("evenodd");
    // Outlines, by painting: on a layer of their own, go through the board's cards bottom to top.
    // Each card first erases its paper from the layer (hiding the outlines of cards under it),
    // then draws its own outline. What's on top always wins, whatever the order or overlap (#19).
    const ink = new Map(); // card instance -> [color, wide]
    for (const [peer, o] of G2.others) {
      for (const [i, , , , hl] of o.cards || []) { const k = G2.inst.get(peer + ":" + i); if (k) ink.set(k, [o.color, !!hl]); }
      if (o.drag) { const k = G2.inst.get(peer + ":" + o.drag[0]); if (k) ink.set(k, [o.color, false]); }
    }
    for (const [i, pl] of Object.entries(G2.me.placed)) if (pl.hl) { const k = G2.inst.get("me:" + i); if (k) ink.set(k, [G2.me.color, true]); }
    for (const i of G2.sel?.cards || []) { const k = G2.inst.get("me:" + i); if (k && !ink.has(k)) ink.set(k, [G2.me.color, false]); }
    if (ink.size) {
      const L = G2.haloLayer || (G2.haloLayer = document.createElement("canvas")), h = L.getContext("2d");
      if (L.width !== Math.round(W * DPR) || L.height !== Math.round(H * DPR)) { L.width = Math.round(W * DPR); L.height = Math.round(H * DPR); }
      h.setTransform(DPR, 0, 0, DPR, 0, 0); h.clearRect(0, 0, W, H);
      for (const card of G2.stack) {
        const box = card.box;
        if (!box) continue;
        const [x, y] = toScreen(box.cx, box.cy), s = box.s * z, bleed = BLEED * (box.s / CARD) * z, r = cardCorner(card.i) * (box.s / CARD) * z;
        h.save(); h.translate(x, y); h.rotate((box.rot || 0) * D2R);
        // Its paper (printed card plus bleed) hides whatever is under it.
        h.globalCompositeOperation = "destination-out";
        h.beginPath(); h.roundRect(-s / 2 - bleed, -s / 2 - bleed, s + 2 * bleed, s + 2 * bleed, r + bleed); h.fill();
        h.globalCompositeOperation = "source-over";
        const mark = ink.get(card);
        if (mark) {
          // Just outside the paper; full width on a card of 150 px and up, thinner as it shrinks.
          const [color, wide] = mark, f = Math.max(0.2, Math.min(1, s / 150)), pad = bleed + (wide ? 5 : 3) * f;
          h.strokeStyle = color; h.lineWidth = Math.max(0.75, (wide ? 6 : 2.5) * f);
          h.beginPath(); h.roundRect(-s / 2 - pad, -s / 2 - pad, s + 2 * pad, s + 2 * pad, r + pad); h.stroke();
        }
        h.restore();
      }
      c.drawImage(L, 0, 0, W, H);
    }
    // Selected notes, outlined in your ink; the box being drawn.
    for (const m of G2.sel?.memos || []) {
      const b = G2.memoInst.get("me:memo:" + m.id)?.box;
      if (!b || G2.drag?.m === m) continue;
      const [x, y] = toScreen(b.cx, b.cy), s = b.s * z, pad = 3;
      c.save(); c.translate(x, y); c.rotate((b.rot || 0) * D2R);
      c.strokeStyle = G2.me.color; c.lineWidth = 2.5; c.beginPath(); c.roundRect(-s / 2 - pad, -s / 2 - pad, s + 2 * pad, s + 2 * pad, 6 * z + pad); c.stroke();
      c.restore();
    }
    if (G2.drag?.kind === "sel" && G2.drag.moved) {
      const d = G2.drag, x = Math.min(d.sx, d.x1), y = Math.min(d.sy, d.y1), w = Math.abs(d.x1 - d.sx), hh = Math.abs(d.y1 - d.sy);
      c.save(); c.strokeStyle = G2.me.color; c.fillStyle = G2.me.color; c.globalAlpha *= 0.08; c.fillRect(x, y, w, hh);
      c.globalAlpha = (1 - ease(G2.intro)) * 0.9; c.lineWidth = 1.5; c.setLineDash([5, 4]); c.strokeRect(x + 0.5, y + 0.5, w, hh); c.restore();
    }
    // Everyone else's cursor, in their ink. No names: the room has no identities.
    for (const [, o] of G2.others) {
      if (!o.cur) continue;
      const [x, y] = toScreen(o.cur[0], o.cur[1]);
      c.fillStyle = o.color;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 3, y + 17); c.lineTo(x + 7.5, y + 12); c.lineTo(x + 14, y + 13); c.closePath(); c.fill();
    }
    c.restore();
  };
}

// ---- state: yours saved, everyone's shared -------------------------------------------------------

function save() {
  if (G2.spread?.waiting) return; // a spread waiting to be kept isn't saved yet
  if (COMPARE) { parent.postMessage({ compare: "placed", placed: G2.me.placed }, location.origin); return; }
  G2.me.savedAt = Date.now();
  // Cards are saved by their value's id, not their place in the deck, so a sort survives the deck changing.
  const id = (i) => G2.deck[i].id, me = G2.me;
  const st = { by: "id", color: me.color, order: me.order.map(id), placed: Object.fromEntries(Object.entries(me.placed).map(([i, p]) => [id(i), p])), memos: (me.memos || []).map(({ id, x, y, rot, z, text, align }) => ({ id, x, y, rot, z, text, align })), savedAt: me.savedAt };
  try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch {}
}
/** Value id -> its place in the deck you're dealt. */
function deckIndex() { return (G2.byId ??= new Map(G2.deck.map((c, i) => [c.id, i]))); }
function send(m) { if (G2.ws?.readyState === WebSocket.OPEN) G2.ws.send(JSON.stringify(m)); }
const r1 = (v) => Math.round(v * 10) / 10;
/**
 * Tells the room where your cards are (and the one you're dragging): everyone draws them from this.
 * Kept tight (#10): the card list goes only when it changes; drag and cursor go at most 30 times a second.
 */
function share() {
  if (!G2.ws || G2.spread?.waiting) return; // nor shared
  // Bottom to top: others draw your cards in this order, so a card you bring forward is on top for them too.
  const cards = Object.entries(G2.me.placed).sort((a, b) => (a[1].z || 0) - (b[1].z || 0)).filter(([i]) => G2.drag?.i !== Number(i) || G2.drag.kind !== "move").map(([i, p]) => [G2.deck[i].id, r1(p.x), r1(p.y), r1(p.rot || 0), p.hl ? 1 : 0]);
  // Your notes: where they are and the length of each line, never the words.
  const memos = sharedMemos().map(memoShape);
  const key = G2.me.color + JSON.stringify(cards) + JSON.stringify(memos);
  if (key !== G2.sentCards) { G2.sentCards = key; send({ t: "cards", c: G2.me.color, cards, memos }); }
  sendMove();
}
/** Your notes as the room has them, in this order (a group being dragged names its notes by place here). */
const sharedMemos = () => myMemos().slice().sort((a, b) => (a.z || 0) - (b.z || 0)).filter((m) => G2.drag?.m !== m && (m.text || "").trim());
/** A selection being dragged, for the room: how far it has come, its other cards' ids and its notes' places. */
function groupMsg() {
  const d = G2.drag, g = d?.kind === "move" && d.moved && d.group;
  if (!g) return null;
  const [dx, dy] = groupShift(g.cards[0] ?? null, g.cards.length ? undefined : g.memos[0]), shared = sharedMemos();
  return [r1(dx), r1(dy), g.cards.map((j) => G2.deck[j].id), g.memos.map((m) => shared.indexOf(m)).filter((k) => k >= 0)];
}
function sendMove() {
  if (!G2.ws) return;
  clearTimeout(G2.moveTimer);
  const wait = G2.moveAt + 34 - Date.now();
  if (wait > 0) { G2.moveTimer = setTimeout(sendMove, wait); return; }
  G2.moveAt = Date.now();
  const d = G2.drag && (G2.drag.kind === "move" || G2.drag.kind === "new") && G2.drag.moved ? [G2.deck[G2.drag.i].id, Math.round(G2.drag.x), Math.round(G2.drag.y), Math.round((G2.drag.k || 1) * 1000) / 1000, r1(G2.drag.rot || (G2.me.placed[G2.drag.i]?.rot ?? 0))] : null;
  send({ t: "move", drag: d, group: groupMsg(), cur: G2.cursor ? [r1(G2.cursor[0]), r1(G2.cursor[1])] : null });
}
function fresh() {
  const order = dealOrder(G2.deck.map((_, i) => i));
  return { color: PALETTE[Math.floor(Math.random() * PALETTE.length)][1], order, placed: {}, memos: [], savedAt: 0 };
}
function adopt(st) {
  if (!st || !Array.isArray(st.order)) return false;
  let order, placed = {};
  if (st.by === "id") {
    // Saved by value id. The deck may have changed since: values it no longer has are dropped, and
    // new ones are shuffled into the cards still on the pile.
    const at = deckIndex(), seen = new Set();
    order = st.order.map((id) => at.get(id)).filter((i) => i !== undefined && !seen.has(i) && seen.add(i));
    for (const [id, p] of Object.entries(st.placed || {})) if (at.has(id) && p && typeof p === "object") placed[at.get(id)] = { ...p };
    const added = G2.deck.map((_, i) => i).filter((i) => !seen.has(i));
    if (added.length) {
      const pile = dealOrder([...order.filter((i) => !(i in placed)), ...added]);
      order = [...order.filter((i) => i in placed), ...pile];
    }
  } else {
    // Saved before cards had ids, by their place in the deck: good only for a deck of the same size.
    if (st.order.length !== G2.deck.length) return false;
    order = st.order.slice(); placed = JSON.parse(JSON.stringify(st.placed || {}));
  }
  const memos = (Array.isArray(st.memos) ? st.memos : []).filter((m) => m && typeof m.text === "string" && [m.x, m.y].every(Number.isFinite)).slice(0, MEMO_MAX)
    .map((m) => ({ id: String(m.id || Math.random().toString(36).slice(2)), x: m.x, y: m.y, rot: Number(m.rot) || 0, z: Number(m.z) || 0, text: m.text.slice(0, MEMO_CHARS), align: [0, 1, 2].includes(m.align) ? m.align : 0 }));
  G2.me = { color: st.color || fresh().color, order, placed, memos, savedAt: st.savedAt || 0 };
  return true;
}

// ---- start --------------------------------------------------------------------------------------

// ---- drawing through riso.artwork (?art=1, while it's compared with the room's renderer) ---------

// The room still lays out the board (S.objects, in board units); this prints it through
// riso.artwork instead. Each card is one placement of its artwork from deck.json, moved as it
// moves; the parts fixed to the screen (landing page, pile, help, end card, popups) are converted
// from the room's objects into screen-pixel artwork, one placement per run between cards. Every
// placement is pinned, so the print's screen and texture stay still on the screen.
const ART = new URLSearchParams(location.search).get("art") !== "0"; // prototype: artwork by default; ?art=0 for the room's renderer
if (ART) landingDrum = true; // the landing's black gets its own drum (see buildPress)
const DECK_MODULE_VERSION = "0.3"; // bump when public/deck.mjs changes
const AB = { art: null, cards: null, values: null, ready: false, owner: new WeakMap(), placed: new Map(), src: new Map(), at: new Map(), order: [] };
const ARTWORK = { schema: "riso-artwork", version: 1, units: "px" };

/** A card's artwork on its stock: paper a little wider than the printed edge, turned with it. */
/** A card design's corner radius (card units): its root frame's, so its paper and outlines round with it. */
function cornerOf(a) { const r = a?.items?.[0]?.corner; return typeof r === "number" && r >= 0 ? r : 8; }
/** Value i's card corner radius. */
const cardCorner = (i) => cornerOf(AB.values?.[i]?.card);
function cardArt(a) {
  const s = CARD + 2 * BLEED;
  return { ...a, items: [{ type: "frame", x: -BLEED, y: -BLEED, w: s, h: s, clip: false, items: [
    { type: "rect", x: 0, y: 0, w: s, h: s, corner: cornerOf(a) + BLEED, swatch: "paper", knockout: true },
    { ...a.items[0], x: BLEED, y: BLEED },
  ] }] };
}
/** A room object (board units) in screen pixels, its swatch resolved to amounts. */
function objToScreen(src) {
  const o = JSON.parse(JSON.stringify(src)), z = S.cam.z;
  o.ink = recipeOf(src); delete o.sw;
  o.x = (o.x - S.cam.x) * z; o.y = (o.y - S.cam.y) * z; o.w *= z; o.h *= z;
  // trap and hold are millimeters on the board: the converter scales them (unitsPerMm, below).
  for (const f of ["size", "st", "r", "tracking", "outline"]) if (typeof o[f] === "number") o[f] *= z;
  if ((o.t === "line" || o.t === "pen") && typeof o.wt === "number") o.wt *= z;
  if (o.fill && typeof o.fill.sp === "number") o.fill.sp *= z;
  if (o.pts) o.pts = o.pts.map((v, i) => (i % 2 ? (v - S.cam.y) : (v - S.cam.x)) * z);
  return o;
}
/** Paper clears every drum under it, as in the room. */
function paperKnocksOut(items) {
  for (const o of items) { if (o.swatch === "paper" && !o.inks) o.knockout = true; if (o.items) paperKnocksOut(o.items); }
}
/** Screen-pixel artwork for a run of the room's objects. */
function screenArt(objs) {
  const { artwork } = riso.artwork.fromPrototype({ frame: { w: W, h: H, clip: false, noBorder: true }, objects: objs.map(objToScreen) },
    { inset: PAD * S.cam.z, darkest: darkestDrum(), unitsPerMm: MM * S.cam.z });
  paperKnocksOut(artwork.items);
  return roundArt(artwork);
}
/** An artwork with its numbers to a hundredth of a pixel: the same content, rebuilt after a pan or zoom,
 *  then reads the same, so the press keeps the artwork it has (no repack). */
function roundArt(a) {
  const walk = (v) => (typeof v === "number" ? Math.round(v * 100) / 100 : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
  return walk(a);
}
/** How much ink a card prints at, 0–1, from what it's doing: in your hand or on the deck it's above the
 *  black, and so is a card put down during this landing; every other card on the board fades with the
 *  black (none under the full black, so nothing shows through; full ink once it's gone). */
function cardInk(c) {
  if (c === G2.drag?.c || c === G2.pileCard || c === G2.fly?.c || G2.lit.has(c) || G2.flies.some((f) => f.c === c)) return 1;
  const others = c.key?.startsWith("me:") ? 1 : OTHERS_INK; // someone else's card: fainter
  const f = (1 - ease(G2.intro)) * others;
  return window.RISO_RUNS ? f : Math.round(f * 40) / 40; // the side build tints a placement (any amount); beta.5 makes an artwork per 1/40
}
const OTHERS_INK = 0.5; // how much ink other people's cards print at
/** A stable id per card instance, for its placement (instances are relabelled when a card lands). */
const CARD_IDS = new WeakMap();
let nextCardId = 1;
function cardId(c) { let id = CARD_IDS.get(c); if (!id) CARD_IDS.set(c, (id = nextCardId++)); return id; }
/** A card's artwork with every ink amount times f (paper stays paper), cached per step. */
const FADED = new Map();
function fadedCard(i, f) {
  const k = i + ":" + f;
  let a = FADED.get(k);
  if (a) return a;
  const scale = (inks) => Object.fromEntries(Object.entries(inks).map(([d, v]) => [d, typeof v === "number" ? v * f : { ...v, from: (v.from ?? 1) * f, to: (v.to ?? 1) * f }]));
  const walk = (o) => {
    if (Array.isArray(o)) return o.map(walk);
    if (!o || typeof o !== "object") return o;
    const out = {};
    for (const [key, v] of Object.entries(o)) out[key] = key === "inks" && v && typeof v === "object" ? scale(v) : walk(v);
    return out;
  };
  a = riso.artwork.parse(walk(JSON.parse(JSON.stringify(AB.cards[i])))).artwork;
  if (FADED.size > 600) FADED.clear();
  FADED.set(k, a);
  return a;
}
/** Places (or moves, or replaces) the placement under key; returns it. */
function placeArt(key, artwork, at, srcKey) {
  let pl = AB.placed.get(key);
  if (pl && srcKey !== undefined && AB.src.get(key) !== srcKey) { pl.set(riso.artwork.parse(artwork).artwork); AB.src.set(key, srcKey); }
  // Moved only when it moved: the library skips unchanged moves, but this skips the call.
  const { sheet, ...to } = at; // sheet: placed on the sheet (its dots the board's), not pinned to the screen
  const atKey = `${to.x},${to.y},${to.scale ?? 1},${to.rotate ?? 0},${to.run?.tint ?? ""},${to.run?.ownSheet ? 1 : ""},${to.run?.inks ?? ""},${to.run?.screens ? JSON.stringify(to.run.screens) : ""}`;
  if (pl) { if (AB.at.get(key) !== atKey) { pl.move(to); AB.at.set(key, atKey); } return pl; }
  pl = AB.art.place(artwork, { ...to, pinned: !sheet });
  AB.placed.set(key, pl); AB.src.set(key, srcKey); AB.at.set(key, atKey);
  return pl;
}
/** Draws a note (its stand-in's place in the order decides where it goes). */
function placeMemoArt(c) {
  const z = S.cam.z, b = c.box, sc = (b.s / MEMO) * z, caret = c.mine && G2.edit === c.m ? Math.min(G2.memoCaret ?? Infinity, (c.m.text || "").length) : false;
  const ink = c.key.startsWith("fly:") || G2.drag?.mc === c ? 1 : Math.round((1 - ease(G2.intro)) * (c.mine ? 1 : OTHERS_INK) * 40) / 40;
  const align = (c.mine ? c.m?.align : c.shape?.[5]) || 0;
  const src = c.mine ? `m:${ink}:${caret}:${align}:${c.m.text}` : `o:${ink}:${JSON.stringify(c.shape)}`;
  return placeArt("memo:" + c.key, memoArt(c.mine, c.m?.text || "", c.shape, ink, caret, align), { ...boardAt(b.cx, b.cy, MEMO, b.s / MEMO, b.rot || 0), ...(OWN_DOTS ? { run: { ownSheet: true } } : {}) }, src);
}
function drawArt() {
  if (!AB.ready) return;
  if (AB.art?.press !== press || AB.rebuild) { // a new press, or new fonts for it
    AB.rebuild = false;
    AB.art?.remove(); AB.art = riso.artwork(press, { atlasSize: 4096, defaultFont: UI_FONT, fonts: AB.fonts ?? [], ...(window.RISO_RUNS ? { board: true } : {}) }); /* ?engine=runs: the side build's board */ AB.placed.clear(); AB.src.clear(); AB.at.clear(); AB.order = [];
    // Rich blacks hold their other inks back from the darkest drum; the landing drum must never be it.
    // (Overrides the package's darkest(); worth a public option in riso.strands.)
    const deckDrums = S.press.drums.length;
    AB.art.darkest = function () {
      let best = 0, L = Infinity;
      for (const d of this.press.drums) { if (d.index >= deckDrums || d.visible === false) continue; const l = this.press.lightness(d.index); if (l < L) { L = l; best = d.index; } }
      return best;
    };
  }
  if (liftStep()) { dirty = true; requestRender(); } // the corner lifting or folding back: next frame too
  const z = S.cam.z, order = [], used = new Set(), seen = new Set();
  // Bare paper first, under the view: on the sheet (its texture the board's), or pinned with ?dots=screen.
  used.add("paper");
  const under = DOTS_ON_SCREEN ? { x: 0, y: 0 } : { x: (S.cam.x + ORIGIN) / MM, y: (S.cam.y + ORIGIN) / MM, scale: 1 / z, sheet: true };
  order.push(placeArt("paper", { ...ARTWORK, items: [{ type: "rect", x: 0, y: 0, w: W, h: H, swatch: "paper", knockout: true }] }, under, `${W}x${H}`));
  let run = [], runs = 0, landing = false;
  const flush = () => {
    if (!run.length) return;
    const key = "screen" + runs++, artwork = screenArt(run), src = JSON.stringify(artwork);
    used.add(key); order.push(placeArt(key, artwork, { x: 0, y: 0 }, src)); run = [];
  };
  for (const o of S.objects) {
    if (!landing && G2.hudSet?.has(o)) { landing = true; flush(); placeLanding(order, used); }
    const c = AB.owner.get(o);
    if (!c) { run.push(o); continue; }
    if (seen.has(c) || !c.box) continue;
    seen.add(c); flush();
    if (c.memo) { used.add("memo:" + c.key); order.push(placeMemoArt(c)); continue; }
    const b = c.box, s = (b.s / CARD) * z, key = "card:" + cardId(c) + ":" + c.i;
    used.add(key);
    // The artwork turns about its root frame's center, at (CARD / 2, CARD / 2) in card units.
    const f = cardInk(c), mine = c.key?.startsWith("me:");
    // Turning over: a dip in size, the faces swapping halfway.
    let back = mine && G2.flipped.has(c.i), dip = 1;
    if (mine && G2.flips.has(c.i)) {
      const t = (performance.now() - G2.flips.get(c.i)) / FLIP_MS;
      if (t >= 1) G2.flips.delete(c.i);
      else { dip = 1 - 0.14 * Math.sin(Math.PI * t); if (t < 0.5) back = !back; }
    }
    const cut = mine && liftShown() === c.i ? cornerGeom(c.i, liftK()) : null; // its corner lifted: cut away
    // A fade: with the side build (?engine=runs) the card's own artwork printed with less ink (the run's
    // tint, no new artwork); with beta.5 an artwork per step. Its back and a lifted corner don't fade.
    const tints = window.RISO_RUNS, sd = s * dip;
    const art = cut ? cornered(c.i, back, cut.f / sd) : back ? backArt(c.i) : f >= 1 || tints ? AB.cards[c.i] : fadedCard(c.i, f);
    // The pile's top card sits on the screen with the pile (its board place follows the view): pinned,
    // so its dots stay with it as the board pans under it.
    const at = boardAt(b.cx, b.cy, CARD, (b.s / CARD) * dip, b.rot || 0, DOTS_ON_SCREEN || c === G2.pileCard);
    // The side build: printed on its own sheet (its dots its own), and in its own inks if it has them
    // (the landing's drum stays the press's).
    const { inks, screens } = AB.values[c.i] ?? {};
    if (tints) at.run = { tint: cut || back ? 1 : f, ...(OWN_DOTS ? { ownSheet: true } : {}), ...(inks ? { inks } : {}), ...(screens ? { screens } : {}) };
    order.push(placeArt(key, art, at, `${c.i}:${tints ? "t" : f}:${back ? "back:" + backKey(c.i) : "front"}:${cut ? Math.round(cut.f / sd) : ""}`));
    // Its flap, just over it (so the notice, the button and the deck stay over both).
    const fold = cut && cornerArt(c.i);
    if (fold) { used.add("corner"); order.push(placeArt("corner", fold, { x: 0, y: 0, ...(tints && { run: { ...(inks && { inks }), ...(screens && { screens }) } }) }, JSON.stringify(fold))); }
  }
  flush();
  if (!landing) placeLanding(order, used);
  for (const [k, pl] of AB.placed) if (!used.has(k)) { pl.remove(); AB.placed.delete(k); AB.src.delete(k); AB.at.delete(k); }
  // Reordered only when the order changed.
  if (order.length !== AB.order.length || order.some((pl, i) => pl !== AB.order[i])) { AB.art.order(order); AB.order = order; }
  AB.art.draw();
  // Type still being drawn into the atlas: keep drawing until it's all there.
  if (AB.art.stats.pending) { dirty = true; requestRender(); }
}
/** An instruction card's stock: the exact inverse of a value card's (cardArt). A value card has a paper
 *  margin of BLEED around it and a 2.5 black line on its edge; an instruction card has a black margin
 *  of BLEED and a 2.5 white line on its edge, with the same corners. */
function insStock(a) {
  const f = a.items[0], s = CARD + 2 * BLEED, edge = { x: BLEED, y: BLEED, w: CARD, h: CARD, corner: 8 };
  return { ...a, items: [{ type: "frame", x: -BLEED, y: -BLEED, w: s, h: s, clip: false, items: [
    { type: "rect", x: 0, y: 0, w: s, h: s, corner: 8 + BLEED, inks: { 0: 1 } },
    { type: "rect", ...edge, swatch: "paper", knockout: true },
    { ...f, x: BLEED, y: BLEED, border: undefined },
    { type: "rect", ...edge, stroke: 2.5, swatch: "paper", knockout: true },
  ] }] };
}
// Instruction cards and the lines they wrap to: instruction-art.js (shared with the deck maker).
const wrapLines = (...a) => instructionCards.wrapLines(...a);
const instructionArt = (c, n) => instructionCards.art(c, n);
/** The instruction pile on the board: its cards' size (board units, set when the pile is dealt so they
 *  start a little bigger than the deck in the corner) and its home, the middle of the first view. */
function insGeom() { const z = G2.lcam.z; return { s: G2.insW * z, size: G2.insW, cx: G2.insHome[0], cy: G2.insHome[1] }; }
/** The landing's own camera: it pans and zooms the instruction pile only (the board's camera stays put);
 *  it starts where the board's camera is, and zooms between LCAM_ZOOM times that. */
const LCAM_ZOOM = [0.3, 3.5]; // (from the zoomed-in start)
const LANDING_ZOOM = 1.3; // how much closer than the board's first view the landing starts
const toLanding = (sx, sy) => [G2.lcam.x + sx / G2.lcam.z, G2.lcam.y + sy / G2.lcam.z];
function landingZoomAt(sx, sy, factor) {
  metaDone("explore");
  const z0 = G2.lcam.z0, z = Math.min(z0 * LCAM_ZOOM[1], Math.max(z0 * LCAM_ZOOM[0], G2.lcam.z * factor)), [lx, ly] = toLanding(sx, sy);
  G2.lcam = { ...G2.lcam, z, x: lx - sx / z, y: ly - sy / z };
  assemble();
}
function landingPanBy(dx, dy) { metaDone("explore"); G2.lcam = { ...G2.lcam, x: G2.lcam.x - dx / G2.lcam.z, y: G2.lcam.y - dy / G2.lcam.z }; assemble(); }
/** Where an instruction card is: its own place, or on its way into the button as the landing fades. */
function insPos(c) {
  const g = insGeom(), h = helpGeom(), t = ease(1 - G2.intro), L = G2.lcam, z = L.z;
  const wx = c.home ? g.cx + ((c.j % 3) - 1) * 6 / z : c.x, wy = c.home ? g.cy + (c.j % 2) * 5 / z : c.y;
  const x = (wx - L.x) * z, y = (wy - L.y) * z; // on screen
  if (c.note) { const d = noticeDock(); return { x: lerp(x, d.x, t), y: lerp(y, d.y, t), k: lerp(1, d.side / g.s, t), rot: lerp(c.rot, d.rot, t) }; }
  const slot = BUTTON_CARDS[c.j % BUTTON_CARDS.length], cs = h.r * BUTTON_CARD;
  return { x: lerp(x, h.cx + slot[0] * h.r, t), y: lerp(y, h.cy + slot[1] * h.r, t), k: lerp(1, cs / g.s, t), rot: lerp(c.rot, slot[2], t) };
}
// ---- the notice card: who else is here --------------------------------------------------------------
// It peeks in from the top right, on the landing and on the board alike; hovering pulls it out a little.
// Taken (clicked or dragged), it joins the instruction pile; when the landing gives way to the board, it
// goes back to its corner rather than into the button with the rest. Its words: notice-card.json, with a
// line added at its bottom (the part that shows in the corner) saying who else is here.
const NOTE_PEEK = [[0.6, 0.34], [0.72, 0.48]]; // how much of its side shows across and down: peeking, pulled out
const NOTE_ROT = -7;
function noticeText() {
  const n = TRY ? 0 : G2.others.size; // a deck tried from the maker is played alone
  return i18n.t("visitors", n); // two lines: the corner shows only so much
}
const NOTE_ART = new Map();
function noticeArt() {
  const text = noticeText();
  const nk = i18n.lang + ":" + text; // the notice card's words are the interface's language
  if (!NOTE_ART.has(nk)) {
    const count = { type: "text", text, size: "small", font: "heading", space: "large" }, own = instructionCards.NOTICE[0];
    const card = own ? { ...own, blocks: [...own.blocks, count], place: "bottom" } : { blocks: [count], tips: [], place: "bottom" };
    const b = instructionArt(card, 0);
    NOTE_ART.set(nk, { art: riso.artwork.parse(insStock(b.art)).artwork, tips: b.tips, links: b.links });
  }
  const n = NOTE_ART.get(nk);
  if (G2.note.j >= 0) { AB.insTips[G2.note.j] = n.tips; AB.insLinks[G2.note.j] = n.links; } // on the pile, its tips and links answer
  return { art: n.art, text };
}
/** Where the notice sits in its corner, on screen: { x, y } its centre, side, rot. */
function noticeDock() {
  const side = 1.05 * 344 * screenUnit(), out = ease(G2.note.out);
  const ax = lerp(NOTE_PEEK[0][0], NOTE_PEEK[1][0], out), ay = lerp(NOTE_PEEK[0][1], NOTE_PEEK[1][1], out);
  return { x: W - ax * side + side / 2, y: ay * side - side / 2, side, rot: NOTE_ROT };
}
/** Whether a point on screen is on the notice in its corner (not when it's on the landing's pile). */
function onNoticeDock(sx, sy) {
  if (!AB.ready || (G2.note.c && G2.intro > 0.5)) return false;
  const d = noticeDock(), [lx, ly] = rotPt(sx, sy, d.x, d.y, -d.rot);
  return Math.abs(lx - d.x) <= d.side / 2 && Math.abs(ly - d.y) <= d.side / 2;
}
/** The notice onto the landing's pile, where it is on screen; returns its entry in G2.ins (on top). */
function takeNotice() {
  const N = G2.note, d = noticeDock(), [lx, ly] = toLanding(d.x, d.y);
  if (N.j < 0) { N.j = AB.ins.length; AB.ins.push(null); AB.insTips.push([]); AB.insLinks.push([]); noticeArt(); }
  if (!N.c) N.c = { j: N.j, note: true, x: lx, y: ly, rot: d.rot, home: false };
  else G2.ins.splice(G2.ins.indexOf(N.c), 1);
  G2.ins.push(N.c);
  return N.c;
}
/** Its place on the pile when a click puts it there: beside the cards, a little up, in landing units. */
function noticeSpot() {
  const g = insGeom();
  return [g.cx + g.size * 0.78, g.cy - g.size * 0.32, 6];
}
/** The instruction card under a point on screen (the topmost), as its index in G2.ins. */
function insAt(sx, sy) {
  if (!G2.ins) return null;
  const s = insGeom().s;
  for (let j = G2.ins.length - 1; j >= 0; j--) {
    const c = G2.ins[j], p = insPos(c), [lx, ly] = rotPt(sx, sy, p.x, p.y, -p.rot);
    if (Math.abs(lx - p.x) <= (s * p.k) / 2 && Math.abs(ly - p.y) <= (s * p.k) / 2) {
      if (c.home) { const g = insGeom(), z = G2.lcam.z; c.x = g.cx + ((c.j % 3) - 1) * 6 / z; c.y = g.cy + (c.j % 2) * 5 / z; c.home = false; }
      return j;
    }
  }
  return null;
}
/** The link under a point on screen, on the topmost instruction card there: { c, link, lx, ly } or null. */
function linkUnder(sx, sy) {
  if (!G2.ins || !AB.insLinks) return null;
  const s = insGeom().s;
  for (let j = G2.ins.length - 1; j >= 0; j--) {
    const c = G2.ins[j], p = insPos(c), k = (s / CARD) * p.k, [rx, ry] = rotPt(sx, sy, p.x, p.y, -p.rot);
    const lx = (rx - p.x) / k + CARD / 2, ly = (ry - p.y) / k + CARD / 2;
    if (lx < 0 || ly < 0 || lx > CARD || ly > CARD) continue;
    const link = AB.insLinks[c.j].find((l) => l.boxes.some((b) => lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h));
    return link ? { c, link, lx, ly } : null; // the topmost card answers
  }
  return null;
}
/** Where a link goes, if it may: a page of this site, or an https:// address (the deck checker allows
 *  only these; checked again here, before anything opens). */
function linkTarget(url) {
  if (typeof url !== "string") return null;
  if (url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\")) return { url, here: true, shown: location.host + url };
  try { const u = new URL(url); return u.protocol === "https:" && !u.username && !u.password ? { url: u.href, here: false, shown: u.host + (u.pathname === "/" ? "" : u.pathname) } : null; } catch { return null; }
}
/** A click on a link: a page of this site opens; an address elsewhere asks first (the label under the
 *  words says where, and a second click opens it). Always in a new tab: the sort stays as it is. */
function followLink(m) {
  const to = linkTarget(m.link.url);
  if (!to) return;
  if (!to.here && G2.linkArm !== m.link) { G2.linkArm = m.link; G2.ilink = m; assemble(); return; }
  G2.linkArm = null;
  window.open(to.url, "_blank", "noopener,noreferrer");
  assemble();
}
/** The label under a link's words: where it goes, or, asked, whether to leave for it. */
function linkLabel(m) {
  const to = linkTarget(m.link.url);
  if (!to) return null;
  const where = to.shown.length > 48 ? to.shown.slice(0, 47) + "…" : to.shown;
  const text = G2.linkArm === m.link ? i18n.t("leaveFor").replace("{where}", where) : `${where} ↗`;
  const size = 14, pad = 8, w = wrapLines(text, size, 1e9, "Space Grotesk", 500).width(text) + 2 * pad, h = size * 1.3 + 2 * pad - 4;
  const [x0, , x1, y1] = phraseBox(m), x = Math.max(8, Math.min(W - w - 8, (x0 + x1) / 2 - w / 2)), y = Math.min(H - h - 8, y1 + 6);
  return { ...ARTWORK, items: [
    { type: "rect", x, y, w, h, corner: 4, inks: { 1: 1 } },
    { type: "text", x, y: y + 1, w, h, text, font: "Space Grotesk", weight: 500, size, align: "center", inset: pad - 2, swatch: "paper", knockout: true },
  ] };
}
/** The tip under a point on screen, on the topmost instruction card there: { c, tip } or null. */
function tipUnder(sx, sy) {
  if (!G2.ins || !AB.insTips) return null;
  const s = insGeom().s;
  for (let j = G2.ins.length - 1; j >= 0; j--) {
    const c = G2.ins[j], p = insPos(c), k = (s / CARD) * p.k, [rx, ry] = rotPt(sx, sy, p.x, p.y, -p.rot);
    const lx = (rx - p.x) / k + CARD / 2, ly = (ry - p.y) / k + CARD / 2;
    if (lx < 0 || ly < 0 || lx > CARD || ly > CARD) continue;
    const tip = AB.insTips[c.j].find((t) => t.boxes.some((b) => lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h));
    return tip ? { c, tip, lx, ly } : null; // the topmost card answers, tip or not
  }
  return null;
}
/** A tip as a card: the instruction cards' stock, its text shrunk to fit if it's long. Cached per tip. */
const TIP_CARDS = new Map();
function tipCard(tip) {
  let a = TIP_CARDS.get(tip);
  if (a) return a;
  const INSET = 28;
  let size = 22;
  while (size > 13 && wrapLines(tip.text, size, CARD - 2 * INSET, "Sato").lines.length * size * 1.3 > CARD - 2 * INSET) size -= 1;
  const art = { schema: "riso-artwork", version: 1, units: "px", items: [{ type: "frame", w: CARD, h: CARD, corner: 8, items: [
    { type: "text", x: 0, y: 0, w: CARD, h: CARD, text: instructionCards.quotes(tip.text), font: "Sato", weight: 400, size, leading: 1.3, inks: { 1: 1 }, inset: INSET },
  ] }] };
  a = riso.artwork.parse(insStock(art)).artwork;
  TIP_CARDS.set(tip, a);
  return a;
}
/** Opens a tip (or closes it, with null). A tip that opens is placed afresh; while it stays open it keeps its place. */
function setTip(t) {
  if (!t || t.tip !== G2.itip?.tip || t.c !== G2.itip?.c) G2.tipAt = null;
  G2.itip = t;
  if (t && G2.metaShown.has("explore")) metaDone("explore"); // a tip open: "zoom and pan" has had its moment
}
// A tip kept on the landing: a click on its phrase leaves the open tip where it is, as one more card in
// the pile (it drags, stacks and goes into the button with the others); a click again takes it off.
const PIN_ART = new Map(); // tip → its index in AB.ins (one per tip, kept for when it's pinned again)
/** Whether a screen point is on the open tip (not kept). */
function onOpenTip(sx, sy) {
  const t = G2.itip;
  if (!t || G2.pins.has(t.tip)) return false;
  const g = tipGeom(t), [lx, ly] = rotPt(sx, sy, g.x, g.y, -g.rot);
  return Math.abs(lx - g.x) <= g.side / 2 && Math.abs(ly - g.y) <= g.side / 2;
}
function togglePin(t) {
  const had = G2.pins.get(t.tip);
  if (had) {
    G2.ins.splice(G2.ins.indexOf(had), 1); G2.pins.delete(t.tip);
    G2.muted = t.tip; setTip(null); assemble(); return;
  }
  const g = tipGeom(t), [lx, ly] = toLanding(g.x, g.y);
  let j = PIN_ART.get(t.tip);
  if (j === undefined) { j = AB.ins.length; AB.ins.push(tipCard(t.tip)); AB.insTips.push([]); AB.insLinks.push([]); PIN_ART.set(t.tip, j); }
  const c = { j, x: lx, y: ly, rot: g.rot, home: false };
  G2.ins.push(c); // on top, where it was showing
  G2.pins.set(t.tip, c);
  assemble();
}
/** The spot on a card where a tip was opened, on screen: its card's place now (dragged, panned or zoomed). */
function tipAnchor(t) {
  const p = insPos(t.c), k = (insGeom().s / CARD) * p.k;
  return rotPt(p.x + (t.lx - CARD / 2) * k, p.y + (t.ly - CARD / 2) * k, p.x, p.y, p.rot);
}
/** An arrow from a phrase to its tip's card (open beside it, or kept and put anywhere; g: its centre,
 *  side and turn): none when the tip's card lies over the pointer. It inverts the landing (white over
 *  the black, black over a card). */
function tipArrow(t, g) {
  const p = insPos(t.c), S = insGeom().s * p.k, T = g.side, q = (v) => Math.round(v * 10) / 10;
  const [ax, ay] = tipAnchor(t);
  const [lx, ly] = rotPt(ax, ay, g.x, g.y, -g.rot), dx = lx - g.x, dy = ly - g.y, h = T / 2;
  if (Math.abs(dx) <= h && Math.abs(dy) <= h) return null; // the tip lies over the pointer
  // The tip card's side facing the phrase: the middle of that side.
  const local = Math.abs(dx) > Math.abs(dy) ? [g.x + Math.sign(dx) * h, g.y] : [g.x, g.y + Math.sign(dy) * h];
  const [ex, ey] = rotPt(local[0], local[1], g.x, g.y, g.rot);
  return arrowArt([q(ax), q(ay), q(ex), q(ey)], q(Math.max(2, 3 * (T / CARD))), p, S);
}
/** An arrow that inverts what it crosses: white over the landing's black, and on the instruction card
 *  (centre p, side `side`, turned p.rot) black over paper and white over the card's type. */
function arrowArt(points, weight, p, side) {
  const landing = S.press.drums.length, line = { type: "line", points, weight, arrow: "end", mode: "invert" };
  const card = { type: "rect", x: p.x - side / 2, y: p.y - side / 2, w: side, h: side, rotate: p.rot };
  return [
    { ...line, inks: { [landing]: 1 } },
    { type: "group", mask: [card], items: [{ ...line, inks: { [landing]: 1 } }, { ...line, inks: { 1: 1 } }] },
  ];
}
/** A tip's phrase on screen, underline and all: the box around it, [x0, y0, x1, y1]. */
function phraseBox(t) {
  const p = insPos(t.c), k = (insGeom().s / CARD) * p.k;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of (t.tip ?? t.link).boxes) for (const [bx, by] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) {
    const [x, y] = rotPt(p.x + (bx - CARD / 2) * k, p.y + (by - CARD / 2) * k, p.x, p.y, p.rot);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}
/** Where the tip card lies: against the card it explains, over its edge, as if laid down beside it. It's
 *  the instruction cards' size, a little more turned than its card, and drawn over the cards. It tries
 *  the card's sides in one order (right, left, below, above), lined up with its phrase, and takes the
 *  first that's clear (on screen, not over other cards); along that side it slides as far as it must to
 *  be clear, and no further. It's placed once, when the tip opens, relative to its card: it pans and
 *  zooms with the cards. */
const TIP_SIDES = [[1, 0, 4], [-1, 0, -4], [0, 1, 3], [0, -1, -3]]; // right, left, below, above: the way out, and the extra turn
const TIP_TUCK = 0.035; // how far the tip lies over its card's edge, of its side: within the card's blank margin
function tipGeom(t) {
  const T = insGeom().s, p = insPos(t.c), S = insGeom().s * p.k;
  if (!G2.tipAt || G2.tipAt.tip !== t.tip) G2.tipAt = { tip: t.tip, ...tipSpot(t, p, S, T) };
  const put = G2.tipAt, [x, y] = rotPt(p.x + put.lx, p.y + put.ly, p.x, p.y, p.rot);
  return { x, y, side: T, rot: p.rot + put.turn };
}
/** The spot for a tip: { lx, ly } its centre from its card's centre in the card's own frame (unturned),
 *  and turn, its extra turn. */
function tipSpot(t, p, S, T) {
  // The phrase's centre, in the card's frame.
  const [px0, py0, px1, py1] = phraseBox(t), [fx, fy] = rotPt((px0 + px1) / 2, (py0 + py1) / 2, p.x, p.y, -p.rot).map((v, i) => v - (i ? p.y : p.x));
  // What it shouldn't cover (the other cards, the deck, the button), as screen boxes: centre, half-size, weight.
  const things = [];
  G2.ins.forEach((c) => { if (c === t.c) return; const q = insPos(c), h = (insGeom().s * q.k) / 2; things.push({ x: q.x, y: q.y, hw: h, hh: h, w: 1 }); });
  const pile = pileGeom(), hb = helpGeom();
  things.push({ x: pile.cx, y: pile.cy, hw: pile.s / 2, hh: pile.s / 2, w: 1 }, { x: hb.cx, y: hb.cy, hw: hb.r, hh: hb.r, w: 1 });
  const span = (a0, a1, lo, hi) => Math.max(0, Math.min(a1, hi) - Math.max(a0, lo));
  const m = 12, h = T / 2, area = T * T;
  const cost = (x, y) => {
    let c = (area - span(x - h, x + h, m, W - m) * span(y - h, y + h, m, H - m)) / area * 2; // off screen
    for (const b of things) c += (b.w * span(x - h, x + h, b.x - b.hw, b.x + b.hw) * span(y - h, y + h, b.y - b.hh, b.y + b.hh)) / area;
    return c;
  };
  const out = S / 2 + T / 2 - T * TIP_TUCK, reach = S / 2 + T / 2 - T * 0.45; // along its side it keeps at least 45% against the card
  let best = null;
  TIP_SIDES.forEach(([dx, dy, turn], rank) => {
    // Lined up with the phrase: its top a little above the phrase's line (or its left edge, below and above).
    const want = dx ? fy + T * 0.3 : fx + T * 0.25;
    for (let s = 0; s <= 8; s++) for (const sign of s ? [1, -1] : [1]) {
      const along = Math.max(-reach, Math.min(reach, want + sign * s * T * 0.08));
      const lx = dx ? dx * out : along, ly = dx ? along : dy * out;
      const [x, y] = rotPt(p.x + lx, p.y + ly, p.x, p.y, p.rot);
      const v = cost(x, y) + rank * 0.06 + (Math.abs(along - want) / T) * 0.1;
      if (!best || v < best.v - 1e-9) best = { v, lx, ly, turn };
    }
  });
  return best;
}
/** The black, the instruction pile and the button, in screen pixels. */
/** The tool's name, top left of the landing: paper showing through the black, in Zorzal. The first thing
 *  done there (a press, the wheel, a key), and the black closes it up from its edges in, once a visit. */
const TITLE_MS = 1800;
function titleGo() { if (G2.titleAt == null && G2.intro > 0.5) { G2.titleAt = performance.now(); titleSoon(); } }
function titleFill() { return G2.titleAt == null ? 0 : Math.min(1, (performance.now() - G2.titleAt) / TITLE_MS); }
function titleSoon() { requestAnimationFrame(() => { assemble(); if (titleFill() < 1) titleSoon(); }); }
function titleArt(fill, a) {
  const u = screenUnit(), D = S.press.drums.length, q = (v) => Math.round(v * 100) / 100;
  // The black closes in from every edge of the letters: the hole shrinks until there's none left. Each line
  // by as much as its own strokes are thick, so all close together.
  const e = fill < 0.5 ? 2 * fill * fill : 1 - Math.pow(-2 * fill + 2, 2) / 2;
  // The default deck: "pressing values from abetter way", moved up into the first line's place. Any other
  // deck (or one tried from the maker): "a custom deck made with" over it.
  const own = DECK_ID === "default" && !TRY, up = (own ? 13 : 0) - LANG_ROOM;
  const text = (x, y, sz, words, font, weight, italic) => ({ type: "text", x: x * u, y: (y - up) * u, w: 40 * sz * u, h: sz * 1.3 * u, text: words, font, weight, italic, size: sz * u, inset: 0, wrap: false });
  const paper = (o, close) => ({ ...o, swatch: "paper", knockout: true, overlap: q(e * o.size * close) });
  // "abetter": hollow, a paper outline round black letters, over a hatched shadow down and to the right.
  // Closing, the outline thins away and the hatching fills in.
  // "abetter way" follows the word before it ("from", "de"…), as far after it as it is after "from"
  const fromW = (metaLetters(i18n.t("from"), 15.5 * u).at(-1)?.[1] ?? 0) / u, dx = fromW ? 31 + fromW + 10.5 - 79 : 0;
  const ab = text(79 + dx, 109.5, 30, "abetter", "TAN Meringue", 400, false), black = { [D]: q(a) };
  const items = [
    ...(own ? [] : [paper(text(31.5, 22.5, 16, i18n.t("customDeck"), "Sato", 400, false), 0.06)]),
    paper(text(30.5, 35.5, 44, "pressing values", "Zorzal", 700, true), 0.1),
    paper(text(31, 127, 15.5, i18n.t("from"), "Sato", 400, false), 0.06),
    { ...ab, x: ab.x + 3 * u, y: ab.y + 3 * u, inks: black, pattern: { kind: "lines", angle: 45, spacing: q(2.6 * u), weight: 0.5, strands: q(e), gaps: 1 } },
    { ...ab, inks: black },
  ];
  const w = 1.2 * u * (1 - e / 0.8); // gone a little before the end, with the letters
  if (w > 0.15) items.push({ ...ab, swatch: "paper", knockout: true, outline: { width: q(w), swatch: "paper", only: true } });
  items.push(paper(text(204 + dx, 110.5, 30, "way", "TAN Meringue", 400, false), 0.07));
  return roundArt({ ...ARTWORK, items });
}
/** The language switch, top left above the title, the same on the landing and the board and always there:
 *  "english · español", the current one underlined. On the landing, paper through the black (as the title);
 *  on the board, in ink. G2.langBoxes: where each name is, for a press. */
const LANG_ROOM = 36; // how far the title sits lower for it, in screen units
function langArt(a) {
  const u = screenUnit(), size = 16 * u, y = 18 * u, ht = size * 1.4, q = (v) => Math.round(v * 100) / 100;
  const ink = { 0: q(1 - a) }, items = [], boxes = [];
  let x = 31.5 * u;
  const word = (text, w) => {
    const box = { type: "text", x: q(x), y: q(y), w: q(w + size), h: q(ht), text, font: "Sato", weight: 400, size: q(size), inset: 0, wrap: false };
    if (a > 0.004) items.push({ ...box, swatch: "paper", knockout: true });
    if (a < 0.996) items.push({ ...box, inks: ink });
  };
  const width = (t) => metaLetters(t, size).at(-1)?.[1] ?? t.length * size * 0.5;
  i18n.LANGS.forEach((l, k) => {
    if (k) { const dot = " · ", w = width(dot); word(dot, w); x += w; }
    const name = i18n.name(l), w = width(name);
    word(name, w);
    if (l === i18n.lang) { // underlined
      const line = { type: "rect", x: q(x), y: q(y + size * 1.22), w: q(w), h: q(Math.max(1, 1.2 * u)) };
      if (a > 0.004) items.push({ ...line, swatch: "paper", knockout: true });
      if (a < 0.996) items.push({ ...line, inks: ink });
    }
    boxes.push({ lang: l, x0: x - 4 * u, x1: x + w + 4 * u, y0: y - 4 * u, y1: y + ht + 4 * u });
    x += w;
  });
  G2.langBoxes = boxes;
  return roundArt({ ...ARTWORK, items });
}
/** The language whose name in the switch is at this point on screen, or null. */
function langAt(sx, sy) { return (PRESET === "play" && G2.langBoxes?.find((b) => sx >= b.x0 && sx <= b.x1 && sy >= b.y0 && sy <= b.y1)?.lang) || null; }
function placeLanding(order, used) {
  const a = ease(G2.intro);
  const put = (key, artwork, at, src) => { used.add(key); order.push(placeArt(key, artwork, at, src)); };
  // One pass of black on the landing's own drum (after the deck's), with its dust and texture. No card
  // prints on that drum, so every card's ink prints over it alike as the cards fade in (cardInk).
  if (a > 0.004) put("black", { ...ARTWORK, items: [{ type: "rect", x: 0, y: 0, w: W, h: H, inks: { [S.press.drums.length]: Math.round(a * 1000) / 1000 } }] }, { x: 0, y: 0 }, `${W}x${H}:${a.toFixed(3)}`);
  // "zoom and pan": once nothing lies on the first instruction card, and no card is in hand
  if (G2.intro > 0.5 && !G2.drag && !G2.metaShown.has("explore") && explorePose()) metaShow("explore");
  { const la = langArt(a); put("lang", la, { x: 0, y: 0 }, JSON.stringify(la)); }
  const tf = titleFill();
  if (a > 0.004 && tf < 1) { const t = titleArt(tf, a); put("title", t, { x: 0, y: 0 }, JSON.stringify(t)); }
  if (G2.ins && G2.intro > 0.02) {
    const s = insGeom().s;
    // The open tip (hidden while a card is being dragged; back on release, placed afresh for where
    // things are then).
    const dragging = G2.drag && G2.drag.kind !== "pan" && G2.drag.kind !== "pinch";
    const tip = G2.itip && G2.intro > 0.5 && !dragging ? G2.itip : null, pin = tip && G2.pins.get(tip.tip);
    for (const c of G2.ins) {
      const p = insPos(c), k = (s / CARD) * p.k;
      if (c.note) { const n = noticeArt(); put("note", n.art, { x: p.x - (CARD / 2) * k, y: p.y - (CARD / 2) * k, scale: k, rotate: p.rot }, n.text); continue; }
      if (!AB.ins[c.j]) continue; // no card behind it (a pile rebuilt under it)
      put("ins:" + c.j, AB.ins[c.j], { x: p.x - (CARD / 2) * k, y: p.y - (CARD / 2) * k, scale: k, rotate: p.rot }, AB.insV);
    }
    // The open tip, over the cards, against its card's side.
    if (tip && !pin) {
      const g = tipGeom(tip), k = g.side / CARD;
      put("tip", tipCard(tip.tip), { x: g.x - (CARD / 2) * k, y: g.y - (CARD / 2) * k, scale: k, rotate: g.rot }, tip.tip.text);
    }
    // An arrow from the phrase under the pointer to its tip, open or kept.
    const at = pin ? insPos(pin) : null;
    const arrow = tip && tipArrow(tip, pin ? { x: at.x, y: at.y, side: insGeom().s * at.k, rot: at.rot } : tipGeom(tip));
    if (arrow) { const a = { ...ARTWORK, items: arrow }; put("tipArrow", a, { x: 0, y: 0 }, JSON.stringify(a)); }
    // A link under the pointer: where it goes.
    const label = G2.ilink && G2.intro > 0.5 && !dragging ? linkLabel(G2.ilink) : null;
    if (label) put("linkLabel", label, { x: 0, y: 0 }, JSON.stringify(label));
  }
  // "Not yours": on someone else's card that was pressed, along its top, fading after a while.
  const nope = nopeArt();
  if (nope) put("nope", nope, { x: 0, y: 0 }, JSON.stringify(nope));
  // The flip button by your selection.
  const fl = flipArt();
  if (fl) { put("flip", fl, { x: 0, y: 0 }, JSON.stringify(fl)); metaShow("flip"); }
  // Meta instructions: words beside the parts of the landing, saying what to do with them.
  if (G2.ins) for (const m of metaHints(a)) put("meta:" + m.key, m.art, m.at, m.src);
  // The notice in its corner (on the pile, it's drawn with the cards above).
  if (!used.has("note")) {
    const d = noticeDock(), k = d.side / CARD, n = noticeArt();
    put("note", n.art, { x: d.x - (CARD / 2) * k, y: d.y - (CARD / 2) * k, scale: k, rotate: d.rot }, n.text);
  }
  // The notes pile, under the button.
  if (memoTime() || G2.memoFly || G2.drag?.kind?.startsWith("memo")) { const pa = padArt(); put("memopad", pa, { x: 0, y: 0 }, JSON.stringify(pa)); }
  // A note held near the pile, or on its way into it: over the pile, under the button.
  const near = G2.drag?.kind?.startsWith("memo") && G2.drag.hold > 0 ? G2.drag.mc : null;
  for (const c of [near, G2.memoFly && !memoFlyPose().gone && G2.memoInst.get("fly:memo")]) if (c?.box) { used.add("memo:" + c.key); order.push(placeMemoArt(c)); }
  if (G2.memoFly) { const pf = poofArt(G2.memoFly); put("poof", pf, { x: 0, y: 0 }, JSON.stringify(pf)); } // the puffs, over the note going
  const art = buttonArt(G2.intro), hs = helpShown(), hg = helpGeom();
  if (hs > 0.02) put("button", art, { x: hg.cx * (1 - hs), y: hg.cy * (1 - hs), scale: hs }, JSON.stringify(art)); // grown about its centre
}
// Meta instructions: words hugging a part of the landing, just outside its edges, turned and moving with it.
// Each fades in at its moment (or is there from the start) and out once its moment has passed, and stays
// gone for the visit. A note can be split over edges, e.g. along the top up to the corner, then down the
// right side from it. Placeholder type and words.
// parts: [{ text, edge, align }]: edge "top" (reads left to right), "right" (reads downwards), "left"
// (reads upwards), or "arc": round a round part, clockwise over its top, centred `at` degrees right of
// its top; align "start", "center" or "end" of the edge as it reads. gap: how far out from the
// edge, in the part's sides; size: the type's, on screen (default: from the part's side). On the landing
// the words are paper showing through its black; a note with board: true is on the board instead, in ink.
const META_BOARD = 15; // the board's labels' type size, in screen units
const DISCARD_MS = 6000; // how long "discard by dragging back to deck" and "discard to remove" stay, at most
/** A label's line, its words in the interface's language (i18n.js), looked up each time it's drawn. */
function words(key, part) { return Object.defineProperty(part, "text", { get: () => i18n.t(key), enumerable: true }); }
// "zoom and pan to explore", round one of the first instruction card's corners: the first of these where
// neither line lies on another card. Each reads up to the corner and on from it.
const EXPLORE_AT = [["top", "end", "right", "start"], ["left", "end", "top", "start"], ["bottom", "end", "rightUp", "start"], ["leftDown", "end", "bottom", "start"]]
  .map(([e1, a1, e2, a2]) => [words("zoomAndPan", { edge: e1, align: a1 }), words("toExplore", { edge: e2, align: a2 })]);
const META = [
  // The cover: up its left edge from the bottom, until it's first dragged.
  { key: "cover", parts: [words("dragToStart", { edge: "left", align: "start" })], on: () => insPose(AB.coverJ), gap: 0.02 },
  // The first instruction card: round its top right corner, once the cover is first let go, until the landing is zoomed or panned.
  { key: "explore", parts: EXPLORE_AT[0], on: explorePose, gap: 0.05, after: true }, // round a corner clear of the other cards
  // The deck in the corner: along its top edge up to the right, once the first built-in card is moved, until the first card is played.
  { key: "pile", parts: [words("dragToPlay", { edge: "top", align: "end" })], on: () => (G2.top ? pileGeom() : null), gap: 0.06, after: true },
  // The first card with a definition put down: along its bottom edge, up to the corner, until a card is turned over.
  { key: "turn", parts: [words("turnOver", { edge: "bottom", align: "end" })], on: () => { const i = G2.turnCard, g = i != null && i in G2.me.placed && cornerGeom(i); return g ? { cx: g.cx, cy: g.cy, s: g.s, rot: g.rot, i } : null; }, edges: ["right", "top", "left"], gap: 0.02, size: () => META_BOARD * screenUnit(), after: true, board: true },
  // The first card drawn (the second, if the first has "turn over"): along its top, until a card goes back.
  { key: "discard", parts: [words("discardCard", { edge: "top", align: "start" })], on: () => { const g = cardPose(G2.discardCard); return g && { ...g, i: G2.discardCard }; }, gap: 0.02, size: () => META_BOARD * screenUnit(), after: true, board: true },
  // The first note: along its top, until a note goes back.
  { key: "memo", parts: [words("discardNote", { edge: "top", align: "start" })], on: () => { const g = memoPose(G2.memoMeta); return g && { ...g, m: G2.memoMeta }; }, gap: 0.03, size: () => META_BOARD * screenUnit(), after: true, board: true },
  // The notes pile, on the board: up its right edge from the bottom of the window, once the landing is first left, until a note is first taken.
  { key: "notes", parts: [words("notes", { edge: "rightUp", align: "start" })], big: true, on: () => {
    // Its start at the bottom of the window: the part slid up along the pile's edge so its lower end is there.
    if (!memoTime()) return null;
    const q = padGeom(), dy = H - 16 * q.u - (q.cy + q.s / 2), [cx, cy] = rotPt(q.cx, q.cy + dy, q.cx, q.cy, q.rot);
    return { cx, cy, s: q.s, rot: q.rot };
  }, gap: 0.01, size: () => META_BOARD * screenUnit(), after: true, board: true },
  // The flip button by a selection: on its left, at its height, from the first selection until the button or space is first used.
  // (A part's line runs past its edge when it's longer: right-aligned on the top edge of a square set so
  // that edge's line sits level with the button and ends just left of it.)
  { key: "flip", parts: [{ get text() { return i18n.t(matchMedia("(hover: none)").matches ? "flipAllTouch" : "flipAll"); }, edge: "top", align: "end" }], on: () => {
    const f = flipGeom();
    if (!f) return null;
    const size = META_BOARD * screenUnit(), s = 4 * size, off = s / 2 + (size * 1.6) / 2;
    return { cx: f.cx - f.r - 6 * f.u - s / 2, cy: f.cy + off, s, rot: 0 };
  }, gap: 0, size: () => META_BOARD * screenUnit(), after: true, board: true },
  // The help button, on the board: over it, once the landing is first left, until it's first clicked.
  { key: "help", parts: [words("instructions", { edge: "arc", at: 15 })], big: true, on: () => { const h = helpGeom(); return { cx: h.cx, cy: h.cy, s: 2 * h.r, rot: 0 }; }, gap: 0.04, size: () => META_BOARD * screenUnit(), after: true, board: true },
];
/** One of your cards on the board, on screen: { cx, cy, s, rot }, or null (not on the board, or in hand). */
function cardPose(i) {
  const b = i != null && i in G2.me.placed && G2.drag?.i !== i && G2.inst.get("me:" + i)?.box, z = S.cam.z;
  return b ? { cx: (b.cx - S.cam.x) * z, cy: (b.cy - S.cam.y) * z, s: b.s * z, rot: b.rot || 0 } : null;
}
/** One of your notes, on screen, or null. */
function memoPose(m) {
  if (!m || !myMemos().includes(m) || G2.drag?.m === m) return null;
  const z = S.cam.z;
  return { cx: (m.x + MEMO / 2 - S.cam.x) * z, cy: (m.y + MEMO / 2 - S.cam.y) * z, s: MEMO * z, rot: m.rot || 0 };
}
/** An instruction card on the landing's pile, on screen: { cx, cy, s, rot }, or null. */
/** Shown once nothing lies on the first instruction card (the cover moved off it, or it clicked to the
 *  top); placed round the corner with the most room. */
function explorePose() {
  const g = insPose(AB.firstInsJ), i = G2.ins?.findIndex((c) => c.j === AB.firstInsJ);
  if (!g || !(i >= 0)) return null;
  const s = insGeom().s, sq = (c) => { const p = insPos(c); return { cx: p.x, cy: p.y, h: (s * p.k) / 2, rot: p.rot }; };
  const above = G2.ins.slice(i + 1).map(sq);
  // covered: any card above it reaches over it (its corners, edge middles or centre)
  const pts = [-0.48, 0, 0.48].flatMap((a) => [-0.48, 0, 0.48].map((b) => rotPt(g.cx + a * g.s, g.cy + b * g.s, g.cx, g.cy, g.rot)));
  if (above.some((q) => pts.some(([x, y]) => onSquare(q, x, y)))) return null;
  const others = G2.ins.filter((c) => c.j !== AB.firstInsJ).map(sq);
  // the notice in its corner, before it's taken onto the pile (then it's one of G2.ins)
  if (!G2.note.c) { const d = noticeDock(), q = { cx: d.x, cy: d.y, h: d.side / 2, rot: d.rot }; others.push(q); above.push(q); }
  const parts = metaPick(g, EXPLORE_AT, 0.055 * g.s, 0.05, others, above);
  return parts ? { ...g, parts } : null;
}
/** Whether a screen point is on a square { cx, cy, h (half its side), rot }, grown by pad. */
function onSquare(q, x, y, pad = 0) { const [u, v] = rotPt(x, y, q.cx, q.cy, -q.rot); return Math.abs(u - q.cx) < q.h + pad && Math.abs(v - q.cy) < q.h + pad; }
/** Whether a label's lines, round the part g (on screen), lie clear of these squares. */
function metaFits(g, parts, size, gap, squares) {
  const ht = size * 1.6, off = g.s / 2 + gap * g.s + ht / 2;
  return parts.every((pt) => {
    const [nx, ny, turn] = META_EDGE[pt.edge], L = metaLetters(pt.text, size).at(-1)?.[1] ?? pt.text.length * size * 0.5;
    // along the edge, in its reading direction: from its start, or back from its end
    const rd = ((g.rot + turn) * Math.PI) / 180, dx = Math.cos(rd), dy = Math.sin(rd);
    const [mx, my] = rotPt(g.cx + nx * off, g.cy + ny * off, g.cx, g.cy, g.rot);
    const from = pt.align === "end" ? g.s / 2 - L : -g.s / 2;
    return [0, 0.25, 0.5, 0.75, 1].every((f) => { const t = from + f * L; return !squares.some((q) => onSquare(q, mx + dx * t, my + dy * t, ht / 2)); });
  });
}
/** Where a label goes, of these options (parts lists, in order of preference): clear of everything if it
 *  can be; else at least of what lies above its own card (the label prints over everything, so on one of
 *  those it would read as above a card its own card is under); else nowhere (null). */
function metaPick(g, options, size, gap, all, above) {
  return options.find((ps) => metaFits(g, ps, size, gap, all)) ?? options.find((ps) => metaFits(g, ps, size, gap, above)) ?? null;
}
/** The board's cards and notes on screen as squares, each with what it is: others' cards (under yours),
 *  your cards (by z), everyone's notes (over the cards; yours, by z, over theirs). */
function boardSquares() {
  const z = S.cam.z, sq = (wx, wy, side, rot, tag) => ({ cx: (wx - S.cam.x) * z, cy: (wy - S.cam.y) * z, h: (side * z) / 2, rot: rot || 0, ...tag });
  const out = [];
  for (const [, o] of G2.others) {
    for (const [, x, y, rot] of o.cards || []) out.push(sq(x + CARD / 2, y + CARD / 2, CARD, rot, { kind: "theirs" }));
    for (const sh of o.memos || []) out.push(sq(sh[0] + MEMO / 2, sh[1] + MEMO / 2, MEMO, sh[2], { kind: "theirMemo" }));
  }
  for (const [i, pl] of Object.entries(G2.me.placed)) { const b = G2.inst.get("me:" + i)?.box; if (b && G2.drag?.i !== Number(i)) out.push(sq(b.cx, b.cy, b.s, b.rot, { kind: "card", i: Number(i), z: pl.z || 0 })); }
  for (const m of myMemos()) if (G2.drag?.m !== m) out.push(sq(m.x + MEMO / 2, m.y + MEMO / 2, MEMO, m.rot, { kind: "memo", m, z: m.z || 0 }));
  const b = G2.drag?.c?.box; // the card in hand, over everything
  if (b) out.push(sq(b.cx, b.cy, b.s, b.rot, { kind: "hand" }));
  return out;
}
/** A board label's line: its own edge if it's clear, else another (h.edges, or its own then the rest). */
function boardParts(h, g, size) {
  const all = boardSquares().filter((q) => !(g.i != null && q.kind === "card" && q.i === g.i) && !(g.m && q.m === g.m));
  const own = g.m ? g.m.z || 0 : G2.me.placed[g.i]?.z || 0;
  const above = all.filter((q) => (g.m ? (q.kind === "memo" && q.z > own) || q.kind === "hand" : q.kind === "hand" || q.kind === "memo" || q.kind === "theirMemo" || (q.kind === "card" && q.z > own)));
  const pt = h.parts[0], edges = [...new Set([pt.edge, ...(h.edges || ["bottom", "top", "right", "left"])])];
  return metaPick(g, edges.map((edge) => [{ ...pt, edge }]), size, h.gap, all, above);
}
function insPose(j) {
  const c = j >= 0 && G2.ins?.find((c) => c.j === j);
  if (!c) return null;
  const p = insPos(c);
  return { cx: p.x, cy: p.y, s: insGeom().s * p.k, rot: p.rot };
}
// Pressing someone else's card: a line along its top saying it isn't yours to move (placeholder words).
const NOPE_MS = 2200, NOPE_FADE = 600;
function nopeSoon() { requestAnimationFrame(() => { assemble(); if (G2.nope) nopeSoon(); }); }
function nopeArt() {
  const n = G2.nope;
  if (!n) return null;
  const age = performance.now() - n.at, b = n.c.box;
  if (age > NOPE_MS || !b || !G2.inst.has(n.c.key)) { G2.nope = null; return null; }
  const z = S.cam.z, rot = b.rot || 0, cx = (b.cx - S.cam.x) * z, cy = (b.cy - S.cam.y) * z, s = b.s * z;
  // Where it was pressed, on the card (turned straight): the nearest edge, and how far along it.
  const [px, py] = rotPt(n.w[0], n.w[1], b.cx, b.cy, -rot), lx = (px - b.cx) * z, ly = (py - b.cy) * z;
  const gaps = { top: s / 2 + ly, bottom: s / 2 - ly, left: s / 2 + lx, right: s / 2 - lx };
  const edge = Object.keys(gaps).reduce((m, k) => (gaps[k] < gaps[m] ? k : m));
  // Out from the edge, along it (as it reads), the turn to read along it, and the press's place along it.
  const E = { top: [[0, -1], [1, 0], 0, lx], bottom: [[0, 1], [1, 0], 0, lx], right: [[1, 0], [0, 1], 90, ly], left: [[-1, 0], [0, -1], -90, -ly] }[edge];
  const [[nx, ny], [ux, uy], turn, along] = E;
  const said = i18n.t(n.text || "notYours");
  const size = 15 * screenUnit(), ht = size * 1.6, L = metaLetters(said, size).at(-1)?.[1] || size * said.length * 0.5;
  const at = L >= s ? 0 : Math.max(-s / 2 + L / 2, Math.min(s / 2 - L / 2, along)); // centred on the press, kept on the edge
  const off = s / 2 + 0.04 * s + ht / 2, [x, y] = rotPt(cx + nx * off + ux * at, cy + ny * off + uy * at, cx, cy, rot);
  const ink = Math.round(Math.min(1, (NOPE_MS - age) / NOPE_FADE) * 1000) / 1000, w = L + 2 * size;
  return { ...ARTWORK, items: [{ type: "text", x: x - w / 2, y: y - ht / 2, w, h: ht, rotate: rot + turn, text: said, font: "Sato", weight: 400, italic: true, size, inset: 0, align: "center", wrap: false, inks: { 0: ink } }] };
}
/** A meta instruction's moment to show has come: it fades in. */
function metaShow(key) { if (!G2.metaShown.has(key)) { G2.metaShown.add(key); animate(); } }
/** A meta instruction's moment has passed: it fades out. */
function metaDone(key) { if (!G2.metaGone.has(key)) { G2.metaGone.add(key); animate(); } }
/** Where each letter of a line starts and ends, as the press sets it: [x0, x1] per letter, in px at `size`. */
function metaLetters(text, size) {
  const obj = (t) => ({ type: "text", x: 0, y: 0, w: 1e5, h: size * 2, text: t, font: "Sato", weight: 400, italic: true, size, inset: 0, wrap: false, inks: { 0: 1 } });
  const width = (t) => { const l = AB.art?.layoutText?.(obj(t + "x"))?.[0]; return l ? l.width : NaN; };
  const x = width("");
  const at = (k) => width(text.slice(0, k)) - x; // up to letter k (a following letter keeps spaces in)
  return [...text].map((_, i) => [at(i), at(i + 1)]);
}
const META_EDGE = { bottom: [0, 1, 0], top: [0, -1, 0], right: [1, 0, 90], left: [-1, 0, -90], rightUp: [1, 0, -90], leftDown: [-1, 0, 90] }; // rightUp: the right edge, read upwards // outward, and the turn to read along it
/** A board label's type: black, over a paper copy of itself grown by a small gap, so whatever is under it
 *  (cards, notes) is cleared round the letters and the words read on their own. */
function boardInk(box, seen, size) {
  const ink = { type: "text", ...box, inks: { 0: Math.round(seen * 1000) / 1000 } };
  // Fading, the gap closes with the ink: from a gap round the letters to nothing (the hole shrinks past them).
  const gap = Math.max(2, size * 0.22), close = size * 0.045;
  return [{ type: "text", ...box, swatch: "paper", knockout: true, overlap: Math.round((close - (close + gap) * seen) * 100) / 100 }, ink];
}
function metaHints(a) {
  const out = [];
  for (const h of META) {
    const f = G2.metaFade.get(h.key) ?? (h.after ? 1 : 0), seen = h.board ? (1 - a) * (1 - f) : a > 0.5;
    let g = f < 1 && seen > 0.01 && h.on();
    if (!g) continue;
    // Built round the part's centre (0, 0) and placed there, so a pan only moves it (the artwork stays the same).
    const at = { x: g.cx, y: g.cy };
    g = { ...g, cx: 0, cy: 0 };
    const size = (h.size ? h.size() : 0.055 * g.s) * (h.big ? CORNER_K : 1);
    // a label on one of your cards or notes: the first edge clear of what lies above it
    if (h.board && h.parts.length === 1 && (g.i != null || g.m)) { const ps = boardParts(h, { ...g, cx: at.x, cy: at.y }, size); if (!ps) continue; g.parts = ps; }
    const ht = size * 1.6, off = g.s / 2 + h.gap * g.s + ht / 2; // the line's middle, this far from the part's
    const items = [];
    for (const pt of g.parts ?? h.parts) {
      if (pt.edge === "arc") {
        // Letter by letter round the circle, each turned to it.
        const R = off, lets = metaLetters(pt.text, size), L = lets.at(-1)?.[1];
        if (!(L > 0)) continue; // the press isn't up yet
        const mid = ((pt.at - 90) * Math.PI) / 180;
        [...pt.text].forEach((ch, i) => {
          if (ch === " ") return;
          const [x0, x1] = lets[i], t = mid + ((x0 + x1) / 2 - L / 2) / R, cw = x1 - x0;
          const x = g.cx + R * Math.cos(t), y = g.cy + R * Math.sin(t);
          const box = { x: x - cw / 2 - size, y: y - ht / 2, w: cw + 2 * size, h: ht, rotate: (t * 180) / Math.PI + 90, text: ch, font: "Sato", weight: 400, italic: true, size, inset: 0, align: "center", wrap: false };
          items.push(...boardInk(box, seen, size));
        });
        continue;
      }
      const [nx, ny, turn] = META_EDGE[pt.edge];
      let [x, y] = rotPt(g.cx + nx * off, g.cy + ny * off, g.cx, g.cy, g.rot);
      // A line longer than its edge runs past it, from its aligned end: the box widened to the line (the
      // text is clipped to its box), its aligned end where it was.
      const L = (metaLetters(pt.text, size).at(-1)?.[1] ?? pt.text.length * size * 0.5) + 4 + size, bw = Math.max(g.s, L);
      if (bw > g.s && pt.align !== "center") {
        const rd = ((g.rot + turn) * Math.PI) / 180, k = ((bw - g.s) / 2) * (pt.align === "end" ? -1 : 1);
        x += Math.cos(rd) * k; y += Math.sin(rd) * k;
      }
      const box = { x: x - bw / 2, y: y - ht / 2, w: bw, h: ht, rotate: g.rot + turn, text: pt.text, font: "Sato", weight: 400, italic: true, size, inset: 2, align: pt.align === "end" ? "right" : pt.align === "center" ? "center" : "left", wrap: false }; // turned, a line's left is where it starts reading
      if (h.board) { items.push(...boardInk(box, seen, size)); continue; }
      // Paper showing through the black, in a black outline (so it reads where it crosses a card); fading,
      // the black closes in from the letters' edges, as on the title, and the outline thins away with it.
      const w = Math.max(2, size * 0.3) * (1 - f);
      if (w > 0.3) items.push({ type: "text", ...box, outline: { width: Math.round(w * 100) / 100, swatch: "landOutline", only: true } });
      items.push({ type: "text", ...box, swatch: "paper", knockout: true, overlap: Math.round(f * size * 0.045 * 100) / 100 });
    }
    // The board's labels: every paper gap first, then all the black type, so no letter's gap cuts into its neighbour.
    const paper = items.filter((o) => o.swatch === "paper" && h.board), rest = items.filter((o) => !(o.swatch === "paper" && h.board));
    const art = roundArt({ ...ARTWORK, swatches: { landOutline: { inks: { [S.press.drums.length]: Math.round(a * 1000) / 1000 } } }, items: [...paper, ...rest] });
    out.push({ key: h.key, art, at, src: JSON.stringify(art) });
  }
  return out;
}

// The button's little cards: [x, y] from its centre in radii, and turn. Instruction cards land on them.
const BUTTON_CARDS = [[-0.2, 0.12, -12], [0.14, -0.06, 9], [0, 0, -2]], BUTTON_CARD = 0.78;
/** The button, bottom left: a little pile of instruction cards in a circle. On the black, a paper
 *  circle and dark patterned cards; on paper, a light patterned circle and plain paper cards. */
function buttonArt(a) {
  const h = helpGeom(), r = h.r, u = h.u, items = [];
  const q = (v) => Math.round(v * 1000) / 1000;
  items.push({ type: "ellipse", x: h.cx - r, y: h.cy - r, w: 2 * r, h: 2 * r, swatch: "paper", knockout: true });
  if (a < 0.99) items.push({ type: "ellipse", x: h.cx - r, y: h.cy - r, w: 2 * r, h: 2 * r, inks: { 1: q(0.45 * (1 - a)) }, pattern: { kind: "lines", angle: 45, spacing: 3.2 * u, weight: 0.45, strands: 1, gaps: 0 } });
  const cs = r * BUTTON_CARD;
  for (const [dx, dy, rot] of BUTTON_CARDS) {
    const box = { x: h.cx + dx * r - cs / 2, y: h.cy + dy * r - cs / 2, w: cs, h: cs, rotate: rot, corner: 3 * u };
    items.push({ type: "rect", ...box, swatch: "paper", knockout: true });
    if (a > 0.01) items.push({ type: "rect", ...box, inks: { 0: q(a) }, pattern: { kind: "crosshatch", angle: 45, spacing: 2.6 * u, weight: 0.35, strands: 1, gaps: 0 } });
    items.push({ type: "rect", ...box, stroke: 1.6 * u, inks: { 0: 1 } });
  }
  // On the board, "¿?" on the top card, the way to the instructions (fades with the landing coming back).
  const [dx, dy, rot] = BUTTON_CARDS.at(-1);
  if (a < 0.99) items.push({ type: "text", x: h.cx + dx * r - cs / 2, y: h.cy + dy * r - cs / 2, w: cs, h: cs, rotate: rot, text: "¿?", font: "Zorzal", weight: 700, italic: true, size: cs * 0.5, inset: 0, align: "center", verticalAlign: "middle", wrap: false, inks: { 0: q(1 - a) } });
  return { ...ARTWORK, items };
}
/** Fetches and checks this board's deck file; null (with a message) if it can't be read. Only the
 *  default deck ships with the app: any other was written by someone else, so it's read as untrusted. */
async function loadDeckFile() {
  let deck, errors;
  try {
    // Versioned, so a browser that cached an older (or wrongly typed) copy fetches it afresh.
    const { parseDeck, dealt, cardInks, cardScreens } = await import("./deck.mjs?v=" + DECK_MODULE_VERSION);
    const env = { artwork: riso.artwork, inks: Object.keys(riso.inks), papers: Object.keys(riso.papers) };
    if (TRY) {
      let mine = null;
      try { mine = JSON.parse(localStorage.getItem("values-sort-maker-1"))?.decks?.find((d) => d?.lid === TRY); } catch {}
      if (!mine) throw new Error("that deck isn't in this browser");
      ({ deck, errors } = parseDeck(mine.deck, env));
    } else {
      const r = await fetch(`decks/${DECK_ID}.json`);
      if (!r.ok) throw new Error(r.status === 404 ? "there's no deck here" : "the server answered " + r.status);
      ({ deck, errors } = parseDeck(await r.text(), env, { untrusted: DECK_ID !== "default" }));
    }
    // A value with its own inks or screens: all of them, its own over the deck's (deck.mjs cardInks, cardScreens).
    if (deck) AB.values = dealt(deck).map((v) => (v.inks || v.screens ? { ...v, ...(v.inks && { inks: cardInks(deck, v) }), ...(v.screens && { screens: cardScreens(deck, v) }) } : v));
  } catch (e) { errors = [{ path: "", message: String(e.message || e) }]; }
  if (deck) return deck;
  console.warn("deck", errors);
  toast("The deck didn't load: " + errors.map((e) => (e.path ? e.path + ": " : "") + e.message).join("; ").slice(0, 200));
  return null;
}
/** The room's press settings with the deck's own press over them. The deck names what a maker
 *  chooses; the rest (print order, each drum's misregistration, seed, quality) stays the app's. */
function deckPress(base, p) {
  return {
    ...base, inks: p.inks.slice(), paper: p.paper, screens: p.screens.slice(),
    drums: p.drums.map((d, i) => ({ ...base.drums[i], lpi: d.lpi, angle: d.angle, density: d.density })),
    fx: { ...base.fx, edges: p.texture.edges, tooth: p.texture.tooth }, slop: p.texture.registration, boil: p.texture.boil,
  };
}
/** The fonts a deck names anywhere (its values, cover and instruction cards): of the card font library, the
 *  board loads only these. */
function fontsNamed(deck) {
  const out = new Set();
  const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (typeof o.font === "string") out.add(o.font); Object.values(o).forEach(walk); } };
  walk(deck);
  return out;
}
/** Loads the fonts the deck names, then takes over drawing. */
async function startArt(deck) {
  if (!deck) {
    // Without the deck there's no landing to show: leave it, so the board pans and zooms.
    G2.intro = G2.introTo = 0; assemble();
    return;
  }
  const link = document.createElement("link"); link.rel = "stylesheet"; link.href = "fonts-ofl/fonts.css"; document.head.append(link);
  await new Promise((r) => { link.onload = r; link.onerror = r; });
  AB.fonts = await printFonts(S.fonts, fontsNamed(deck)); // the press shapes these itself, glyph by glyph
  AB.deckFile = deck;
  AB.cards = AB.values.map((v) => riso.artwork.parse(cardArt(v.card)).artwork);
  // Every face the cards and screens name, loaded before any type is laid out.
  const faces = new Set();
  const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (o.type === "text" || o.t === "text") faces.add(`${o.italic ? "italic " : ""}${o.weight ?? 500} 16px "${o.font || UI_FONT}"`); Object.values(o).forEach(walk); } };
  walk(deck.values); walk(deck.cover); walk(G2.scene); faces.add(`400 16px "${UI_FONT}"`); instructionCards.FACES.forEach((f) => faces.add(f));
  await Promise.all([...faces].map((f) => document.fonts.load(f).catch(() => {})));
  await document.fonts.ready;
  // The instruction pile: the cover on top, then the instruction cards in order beneath it. Built once
  // the fonts are in, so the tips' underlines are measured as the type prints.
  // The deck's own instruction cards, then the ones every deck ends with.
  await instructionCards.ready;
  buildIns(deck);
  // The interface's language switched: the built-in cards are the new language's, the rest redraws itself.
  i18n.onChange(() => { if (AB.ready) { buildIns(deck); assemble(); } });
  G2.lcam = { ...S.cam, z0: S.cam.z }; // the landing's camera starts where the board's is
  G2.insW = (1.05 * 344 * screenUnit()) / G2.lcam.z; // a little bigger than the deck in the corner, at this zoom
  G2.insHome = toLanding(W * 0.46, H * 0.5);
  // The landing starts zoomed in on the pile (LANDING_ZOOM times), about its middle.
  { const z = G2.lcam.z * LANDING_ZOOM; G2.lcam = { ...G2.lcam, z, z0: z, x: G2.insHome[0] - (W * 0.46) / z, y: G2.insHome[1] - (H * 0.5) / z }; }
  AB.ready = true;
  artDraw = drawArt;
  invalidate();
}

// ---- compare.html: the same board through both renderers, side by side ---------------------------

// ?compare: every card laid out on the board, no landing page, nothing saved, not in the shared
// room. The camera and the cards' places go to the page around it, which passes them to the other side.
const COMPARE = new URLSearchParams(location.search).has("compare");
function startCompare() {
  const cols = 4, gap = 60, step = CARD + gap, n = G2.deck.length, rows = Math.ceil(n / cols);
  G2.me = { color: "#0078bf", order: G2.deck.map((_, i) => i), placed: {}, savedAt: 0 };
  G2.deck.forEach((_, i) => { G2.me.placed[i] = { x: (i % cols) * step, y: Math.floor(i / cols) * step, rot: 0, z: i + 1 }; });
  G2.intro = G2.introTo = 0;
  const w = cols * step - gap, h = rows * step - gap, z = Math.min(W / (w + 160), H / (h + 160));
  S.cam = { z, x: w / 2 - W / 2 / z, y: h / 2 - H / 2 / z };
  let applying = false;
  const base = cameraMoved;
  cameraMoved = function () { base(); if (!applying) parent.postMessage({ compare: "cam", cam: S.cam }, location.origin); };
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data?.compare) return;
    applying = true;
    if (e.data.compare === "cam") { S.cam = { ...e.data.cam }; cameraMoved(); }
    if (e.data.compare === "placed") { G2.me.placed = e.data.placed; assemble(); invalidate(); }
    applying = false;
  });
}

async function startPlay() {
  // cards.json: the room's swatches, fonts and press settings (and, for ?art=0, the cards as room objects).
  const [deck, scene, file] = await Promise.all([fetch("cards.json").then((r) => r.json()), fetch("scenes.json").then((r) => r.json()), ART ? loadDeckFile() : null]);
  // Drawn as artwork, the cards are the deck file's values: the room only needs each card's frame.
  // If the deck didn't load, the default deck's board still shows the room's cards; any other is empty.
  G2.deck = file ? AB.values.map((v) => ({ id: v.id, name: v.word, objects: [] })) : ART && DECK_ID !== "default" ? [] : deck.cards.map((c) => ({ ...c, id: "v" + c.n })); // the default deck's ids
  G2.scene = scene;
  S.swatches = deck.swatches; S.fonts = deck.fonts || [];
  if (deck.press) S.press = deck.press;
  if (file) S.press = deckPress(S.press, file.press);
  S.press.view = "print";
  G2.boil = boilLevel(S.press.boil);
  S.press.boil = false; // still while loading: boilWhenSettled() turns it on
  buildPress(); afterInkChange();
  const fontsIn = loadFonts(); // Zorzal and Sato: in before the instruction cards are measured (startArt)
  let st = null;
  try { st = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch {}
  if (file) AB.deckFile = file; // known before the deal: the deck says whether it's shuffled
  if (!adopt(st)) G2.me = fresh();
  watchEditors();
  { const z = startZoom(); S.cam = { z, x: -W / 2 / z, y: -H / 2 / z }; }
  G2.intro = G2.introTo = 1;
  if (COMPARE) startCompare();
  if (!ART) G2.intro = G2.introTo = 0; // the room's renderer (?art=0) has no landing: straight to the board
  assemble(); cameraMoved();
  if (ART) { await fontsIn; await startArt(file); }
  boilWhenSettled();
}

// What others send is checked before it's drawn: the server checks it too, but trust neither.
const okColor = (c) => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : "#88898a");
// Others name cards by value id; here they become places in your copy of the deck. A card this copy
// doesn't have (their deck is newer or older than yours) is left out.
const okCards = (a) => (Array.isArray(a) ? a.filter((x) => Array.isArray(x) && deckIndex().has(x[0]) && x.slice(1, 4).every(Number.isFinite)).slice(0, G2.deck.length).map((x) => [deckIndex().get(x[0]), ...x.slice(1)]) : []);
const okDrag = (d) => (Array.isArray(d) && deckIndex().has(d[0]) && d.slice(1, 5).every(Number.isFinite) ? [deckIndex().get(d[0]), ...d.slice(1)] : null);
const okMemos = (a) => (Array.isArray(a) ? a.filter((x) => Array.isArray(x) && x.slice(0, 4).every(Number.isFinite) && Array.isArray(x[4]) && x[4].every(Number.isFinite)).slice(0, MEMO_MAX)
  .map((x) => [x[0], x[1], x[2], Math.max(MEMO_SIZES[1], Math.min(MEMO_SIZES[0], x[3])), x[4].slice(0, 16).map((w) => Math.max(0, Math.min(1, w))), [0, 1, 2].includes(x[5]) ? x[5] : 0]) : []);
const okGroup = (g) => (Array.isArray(g) && g.length === 4 && Number.isFinite(g[0]) && Number.isFinite(g[1]) && Array.isArray(g[2]) && Array.isArray(g[3])
  ? { d: [g[0], g[1]], cards: new Set(g[2].filter((id) => deckIndex().has(id)).map((id) => deckIndex().get(id))), memos: new Set(g[3].filter(Number.isInteger)) } : null);
const okCur = (c) => (Array.isArray(c) && c.length === 2 && c.every(Number.isFinite) ? c : null);

/**
 * No two players share an ink: if someone already in the room has yours, take an unused one.
 * Only the newcomer changes (this runs on joining), so players already there keep theirs.
 */
function freeInk() {
  const used = new Set([...G2.others.values()].map((o) => o.color.toLowerCase()));
  if (!used.has(G2.me.color.toLowerCase())) return;
  const free = PALETTE.map((p) => p[1]).filter((c) => !used.has(c));
  if (!free.length) return; // more players than inks
  G2.me.color = free[Math.floor(Math.random() * free.length)];
  save(); share(); // the card list carries the ink, so this resends it
}

/** The deck changed (edited together in the maker, server/edit.js): loaded again in place. Your sort,
 *  kept by value id, carries over: a value taken out leaves the board, a new one joins the deck.
 *  PROTOTYPE, with editing together. */
/** After a change to the deck: what was drawn of each card is kept, under its new place in the deck, and
 *  only what changed is drawn again: a card's front when its design changed, its back when its word or
 *  meaning did (a lock changes only the back's "edit card", which follows it by itself). `now[j]` is card
 *  j's old place (-1: new) and what of it changed. */
function keepDrawn(now) {
  const to = new Map(now.flatMap((n, j) => (n.i >= 0 ? [[n.i, j]] : [])));
  const front = (j) => now[j].front, back = (j) => now[j].back;
  // The cards on the board (yours, the others', one flying): the same ones, at their new places.
  const inst = new Map();
  for (const [key, c] of G2.inst) {
    if (typeof c.i !== "number") { inst.set(key, c); continue; }
    const j = to.get(c.i);
    if (j === undefined) continue; // no longer in the deck
    const k = /:\d+$/.test(key) ? key.replace(/\d+$/, String(j)) : key;
    if (c.key === key) c.key = k;
    c.i = j; c.at = null; inst.set(k, c);
  }
  G2.inst = inst;
  // Their placements on the press: the same, unless what they show changed.
  const placed = new Map(), src = new Map(), at = new Map();
  for (const [k, pl] of AB.placed) {
    const m = /^card:(\d+):(\d+)$/.exec(k);
    if (!m) { placed.set(k, pl); src.set(k, AB.src.get(k)); at.set(k, AB.at.get(k)); continue; }
    const j = to.get(Number(m[2]));
    if (j === undefined) { pl.remove(); continue; }
    const nk = `card:${m[1]}:${j}`, was = String(AB.src.get(k) ?? "");
    const stale = (front(j) && was.includes(":front:")) || (back(j) && was.includes(":back:"));
    placed.set(nk, pl); at.set(nk, AB.at.get(k));
    if (!stale) src.set(nk, was.replace(/^\d+:/, j + ":").replace(/back:\d+:/, `back:${j}:`));
  }
  AB.placed = placed; AB.src = src; AB.at = at;
  // The cached artworks: faded fronts and backs, under their new places.
  const move = (cache, changed) => {
    const out = [...cache].flatMap(([k, v]) => { const j = to.get(Number(k.split(":")[0])); return j === undefined || changed(j) ? [] : [[k.replace(/^\d+/, String(j)), v]]; });
    cache.clear(); for (const [k, v] of out) cache.set(k, v);
  };
  move(FADED, front); move(BACKS, back);
  CORNERED = { key: "", art: null };
}
async function reloadDeck() {
  if (TRY || !ART || !AB.ready) return;
  // Not while a card is in hand or a spread waits: once it's put down.
  if (G2.drag || G2.spread || G2.deal || G2.glides.size || G2.reloading) { clearTimeout(G2.reloadTimer); G2.reloadTimer = setTimeout(reloadDeck, 700); return; }
  G2.reloading = true;
  try {
    save();
    const ids = (i) => G2.deck[i]?.id, flipped = [...G2.flipped].map(ids);
    // What you'd selected, by card id and by note's place among yours: it stays selected.
    const sel = G2.sel && { cards: [...G2.sel.cards].map(ids), memos: [...G2.sel.memos].map((m) => myMemos().indexOf(m)) };
    const theirs = [...G2.others.values()].map((o) => [o, (o.cards || []).map(([i, ...r]) => [ids(i), ...r])]);
    const oldValues = AB.values, oldFile = AB.deckFile, oldCards = AB.cards;
    const deck = await loadDeckFile(); // AB.values: the new deck's
    if (!deck) return;
    AB.deckFile = deck;
    // Each card: where it was (-1: new), and whether its front or back changed.
    const was = new Map(oldValues.map((v, i) => [v.id, i]));
    const same = (a, b, k) => JSON.stringify(a?.[k]) === JSON.stringify(b?.[k]);
    const now = AB.values.map((v) => {
      const i = was.get(v.id) ?? -1, o = oldValues[i];
      // New inks or screens print both faces again (a placement keeps the inks it was given).
      const inks = !same(o, v, "inks") || !same(o, v, "screens");
      return { i, front: !o || inks || !same(o, v, "card"), back: !o || inks || !same(o, v, "word") || !same(o, v, "meaning") };
    });
    const moved = now.length !== oldValues.length || now.some((n, j) => n.i !== j);
    const rest = (d) => JSON.stringify({ ...d, values: null, press: null }); // the cover, instruction cards, name…
    const pressChanged = !same(oldFile, deck, "press"), restChanged = rest(oldFile) !== rest(deck);
    const had = fontsNamed(oldFile), newFont = [...fontsNamed(deck)].some((f) => !had.has(f));
    AB.cards = now.map((n, j) => (n.front ? riso.artwork.parse(cardArt(AB.values[j].card)).artwork : oldCards[n.i]));
    if (moved) {
      // Your cards, flips, selection and the others' cards, by id at their new places.
      G2.deck = AB.values.map((v) => ({ id: v.id, name: v.word, objects: [] }));
      G2.byId = null;
      let st = null;
      try { st = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch {}
      if (!adopt(st)) G2.me = fresh();
      G2.flipped = new Set(flipped.filter((id) => deckIndex().has(id)).map((id) => deckIndex().get(id)));
      for (const [o, cards] of theirs) o.cards = okCards(cards);
      G2.sel = sel && {
        cards: new Set(sel.cards.filter((id) => deckIndex().has(id)).map((id) => deckIndex().get(id)).filter((i) => i in G2.me.placed)),
        memos: new Set(sel.memos.map((k) => myMemos()[k]).filter(Boolean)),
      };
      if (!selCount()) G2.sel = null;
      G2.turns.clear(); G2.flips.clear(); G2.hoverCard = G2.tapCard = null;
    } else G2.deck.forEach((c, j) => { c.name = AB.values[j].word; });
    keepDrawn(now);
    if (newFont) { AB.fonts = await printFonts(S.fonts, fontsNamed(deck)); AB.rebuild = true; } // a font the edit brought in: loaded, everything drawn again
    if (pressChanged) { S.press = deckPress(S.press, deck.press); S.press.view = "print"; buildPress(); afterInkChange(); AB.src.clear(); }
    if (pressChanged || restChanged) buildIns(deck);
    if (moved) { save(); share(); }
    assemble(); invalidate();
  } finally { G2.reloading = false; }
}

function onRoom(m) {
  if (!m || typeof m !== "object") return;
  if (m.t === "deck") { reloadDeck(); return; }
  if (m.t === "hello" && m.peers && typeof m.peers === "object") {
    G2.others.clear();
    for (const [id, p] of Object.entries(m.peers)) if (p) G2.others.set(id, { color: okColor(p.c), cards: okCards(p.cards), memos: okMemos(p.memos), drag: okDrag(p.drag), cur: okCur(p.cur) });
    freeInk();
  } else if (typeof m.id !== "string") return;
  else if (m.t === "cards") {
    const o = G2.others.get(m.id) || { drag: null, cur: null };
    G2.others.set(m.id, { ...o, color: okColor(m.c), cards: okCards(m.cards), memos: okMemos(m.memos), group: null }); // put down: where they are now
  } else if (m.t === "move") {
    const o = G2.others.get(m.id);
    if (!o) return;
    o.drag = okDrag(m.drag); o.group = okGroup(m.group); o.cur = okCur(m.cur);
  } else if (m.t === "leave") G2.others.delete(m.id);
  else return;
  assemble();
}

/** Joins this deck's room (one for everyone playing the deck). Without it the game is single-player, as before. */
async function playConnect() {
  if (COMPARE || TRY) return; // compare.html, or a deck tried from the maker: on its own, not in the shared room
  while (!G2.deck) await new Promise((r) => setTimeout(r, 50));
  if (!/^https?:$/.test(location.protocol)) return; // opened as a file
  let wait = 1000;
  const open = () => {
    const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room/" + DECK_ID);
    ws.onopen = () => { wait = 1000; G2.ws = ws; G2.sentCards = ""; share(); };
    ws.onmessage = (e) => { try { onRoom(JSON.parse(e.data)); } catch {} };
    ws.onclose = () => {
      if (G2.ws === ws) G2.ws = null;
      if (G2.others.size) { G2.others.clear(); assemble(); }
      setTimeout(open, wait);
      wait = Math.min(wait * 2, 30000);
    };
  };
  open();
}

// The room calls these two; G2 and pileGeom are there for tests.
Object.assign(window, { startPlay, playConnect, G2, pileGeom, endLinkAt });
})();
