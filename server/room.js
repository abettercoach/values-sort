// The shared rooms (ADR-0003, #10): one room per deck, for everyone playing that deck. Each player
// sends their presence and the relay forwards it to everyone else in the room. Everything lives in
// memory and is gone when a player disconnects; a room is gone when its last player leaves.
// Privacy (AGENTS.md hard rule 3): nothing is logged or stored. No messages, ids or IPs.
//
// Protocol, JSON over one WebSocket at /room/<deck id>:
//   client → server  { t: "cards", c, cards: [[id, x, y, rot, hl], ...], memos: [[x, y, rot, size, [line, ...], align], ...] }
//                    when cards, notes or ink change. A note is its place, turn, type size and each line's
//                    length (0–1 of its width), and how its lines line up (0 left, 1 centre, 2 right):
//                    never its words, which stay in the writer's browser.
//                    { t: "move", drag: [id, x, y, scale, rot] | null, group: [dx, dy, [id, ...], [note, ...]] | null,
//                      cur: [x, y] | null }   ≤ 30/s. group: a selection dragged with the card in hand, how far
//                      it has come, its other cards' ids and its notes (by place in the sender's notes list).
//   A card is named by its value's id in the deck file, so players whose copies of a deck differ
//   (it was published again while they played) still agree on which card is which.
//   server → client  { t: "hello", peers: { id: { c, cards, memos, drag, cur } } }   on connect
//                    { t: "cards", id, c, cards, memos } · { t: "move", id, drag, group, cur } · { t: "leave", id }
//                    { t: "deck" }   the deck was changed (edited together, server/edit.js): load it again

import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";

export const LIMITS = {
  maxPayload: 32 * 1024, // 300 cards with ids of ~12 characters is ~14 KB (the longest ids, 40, fit about 400 cards)
  maxPeers: 200, // in one room
  maxPeersTotal: 2000, // in all rooms together
  maxMemos: 30, // notes per player
  maxMemoLines: 16,
  maxCards: 300, // the most values a deck holds (public/deck.mjs); the client also checks against its own deck
  ratePerSecond: 60, // twice the client's 30/s, to absorb bursts
  burst: 120,
  pingMs: 30_000,
};

const isNum = Number.isFinite;
const COLOR = /^#[0-9a-f]{6}$/i;
const ID = /^[A-Za-z0-9_-]{1,40}$/; // a value's id (public/deck.mjs)
const isId = (id) => typeof id === "string" && ID.test(id);

/** Validates a client message; returns a clean copy or null. */
export function clean(msg) {
  if (!msg || typeof msg !== "object") return null;
  if (msg.t === "cards") {
    if (typeof msg.c !== "string" || !COLOR.test(msg.c)) return null;
    if (!Array.isArray(msg.cards) || msg.cards.length > LIMITS.maxCards) return null;
    const cards = [];
    for (const a of msg.cards) {
      if (!Array.isArray(a) || !isId(a[0]) || !a.slice(1, 4).every(isNum)) return null;
      cards.push([a[0], a[1], a[2], a[3], a[4] ? 1 : 0]);
    }
    const memos = [];
    if (msg.memos != null) {
      if (!Array.isArray(msg.memos) || msg.memos.length > LIMITS.maxMemos) return null;
      for (const m of msg.memos) {
        if (!Array.isArray(m) || m.length !== 6 || !m.slice(0, 4).every(isNum) || ![0, 1, 2].includes(m[5])) return null;
        if (!Array.isArray(m[4]) || m[4].length > LIMITS.maxMemoLines || !m[4].every((w) => isNum(w) && w >= 0 && w <= 1)) return null;
        memos.push([m[0], m[1], m[2], m[3], m[4].slice(), m[5]]);
      }
    }
    return { t: "cards", c: msg.c.toLowerCase(), cards, memos };
  }
  if (msg.t === "move") {
    const d = msg.drag, cur = msg.cur;
    const drag = Array.isArray(d) && isId(d[0]) && d.length === 5 && d.slice(1).every(isNum) ? d.slice() : null;
    if (d != null && !drag) return null;
    const c = Array.isArray(cur) && cur.length === 2 && cur.every(isNum) ? cur.slice() : null;
    if (cur != null && !c) return null;
    const g = msg.group;
    const group = Array.isArray(g) && g.length === 4 && isNum(g[0]) && isNum(g[1]) && Array.isArray(g[2]) && g[2].length <= LIMITS.maxCards && g[2].every(isId)
      && Array.isArray(g[3]) && g[3].length <= LIMITS.maxMemos && g[3].every((k) => Number.isInteger(k) && k >= 0 && k < LIMITS.maxMemos) ? [g[0], g[1], g[2].slice(), g[3].slice()] : null;
    if (g != null && !group) return null;
    return { t: "move", drag, group, cur: c };
  }
  return null;
}

/** Same-origin only: other sites can't open the room from their pages. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * @param {import("node:http").Server} server
 * @param {{ hasDeck: (id: string) => boolean }} options Only decks that exist have a room.
 */
export function attachRoom(server, { hasDeck }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.maxPayload });
  const rooms = new Map(); // deck id -> Map(ws -> { id, c, cards, memos, drag, cur, tokens, last, alive })
  let total = 0;

  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url, "http://x").pathname;
    if (path.startsWith("/edit/")) return; // editing a deck together: server/edit.js
    const deck = path.startsWith("/room/") ? path.slice("/room/".length) : null;
    const full = total >= LIMITS.maxPeersTotal || (rooms.get(deck)?.size ?? 0) >= LIMITS.maxPeers;
    if (deck === null || !hasDeck(deck) || !sameOrigin(req) || full) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => join(ws, deck));
  });

  function join(ws, deck) {
    let peers = rooms.get(deck);
    if (!peers) rooms.set(deck, (peers = new Map()));
    total++;
    const others = (except, data) => {
      for (const [w] of peers) if (w !== except && w.readyState === w.OPEN) w.send(data);
    };
    const me = { id: randomBytes(6).toString("base64url"), c: null, cards: [], memos: [], drag: null, cur: null,
      tokens: LIMITS.burst, last: Date.now(), alive: true };
    const snapshot = {};
    for (const p of peers.values()) if (p.c) snapshot[p.id] = { c: p.c, cards: p.cards, memos: p.memos, drag: p.drag, cur: p.cur };
    peers.set(ws, me);
    ws.send(JSON.stringify({ t: "hello", peers: snapshot }));

    ws.on("pong", () => (me.alive = true));
    ws.on("message", (raw, binary) => {
      // Token bucket: over the rate, messages are dropped; a client far over it is disconnected.
      const now = Date.now();
      me.tokens = Math.min(LIMITS.burst, me.tokens + ((now - me.last) / 1000) * LIMITS.ratePerSecond);
      me.last = now;
      if (me.tokens < 1) return me.tokens < -LIMITS.burst ? ws.terminate() : void (me.tokens -= 1);
      me.tokens -= 1;

      if (binary) return;
      let msg;
      try {
        msg = clean(JSON.parse(raw.toString()));
      } catch {
        return;
      }
      if (!msg) return;
      if (msg.t === "cards") {
        me.c = msg.c;
        me.cards = msg.cards; me.memos = msg.memos;
        others(ws, JSON.stringify({ t: "cards", id: me.id, c: me.c, cards: me.cards, memos: me.memos }));
      } else if (me.c) {
        me.drag = msg.drag;
        me.cur = msg.cur;
        others(ws, JSON.stringify({ t: "move", id: me.id, drag: me.drag, group: msg.group, cur: me.cur })); // group: passed on, not kept
      }
    });
    ws.on("error", () => {}); // e.g. an oversized message; the socket closes, and nothing is logged
    ws.on("close", () => {
      peers.delete(ws);
      total--;
      if (!peers.size && rooms.get(deck) === peers) rooms.delete(deck);
      if (me.c) others(ws, JSON.stringify({ t: "leave", id: me.id }));
    });
  }

  // Drop connections that stopped answering.
  const timer = setInterval(() => {
    for (const peers of rooms.values()) for (const [ws, p] of peers) {
      if (!p.alive) { ws.terminate(); continue; }
      p.alive = false;
      ws.ping();
    }
  }, LIMITS.pingMs);
  timer.unref();
  server.on("close", () => clearInterval(timer));

  /** The deck changed (edited together): its boards load it again. */
  const deckChanged = (deck) => { for (const [w] of rooms.get(deck) ?? []) if (w.readyState === w.OPEN) w.send(JSON.stringify({ t: "deck" })); };
  return { wss, rooms, deckChanged };
}
