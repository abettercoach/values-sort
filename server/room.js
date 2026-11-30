// The shared room (ADR-0003, #10): one room for everyone. Each player sends their presence and
// the relay forwards it to everyone else. Everything lives in memory and is gone when a player
// disconnects. Privacy (AGENTS.md hard rule 3): nothing is logged or stored. No messages, ids or IPs.
//
// Protocol, JSON over one WebSocket at /room:
//   client → server  { t: "cards", c, cards: [[i, x, y, rot, hl], ...] }   when cards or ink change
//                    { t: "move", drag: [i, x, y, scale, rot] | null, cur: [x, y] | null }   ≤ 30/s
//   server → client  { t: "hello", peers: { id: { c, cards, drag, cur } } }   on connect
//                    { t: "cards", id, c, cards } · { t: "move", id, drag, cur } · { t: "leave", id }

import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";

export const LIMITS = {
  maxPayload: 16 * 1024, // 117 cards at ~40 bytes each is ~5 KB
  maxPeers: 200,
  maxCards: 117, // the deck board's size; the client also checks against its own deck
  ratePerSecond: 60, // twice the client's 30/s, to absorb bursts
  burst: 120,
  pingMs: 30_000,
};

const isNum = Number.isFinite;
const COLOR = /^#[0-9a-f]{6}$/i;
const isIndex = (i) => Number.isInteger(i) && i >= 0 && i < LIMITS.maxCards;

/** Validates a client message; returns a clean copy or null. */
export function clean(msg) {
  if (!msg || typeof msg !== "object") return null;
  if (msg.t === "cards") {
    if (typeof msg.c !== "string" || !COLOR.test(msg.c)) return null;
    if (!Array.isArray(msg.cards) || msg.cards.length > LIMITS.maxCards) return null;
    const cards = [];
    for (const a of msg.cards) {
      if (!Array.isArray(a) || !isIndex(a[0]) || !a.slice(1, 4).every(isNum)) return null;
      cards.push([a[0], a[1], a[2], a[3], a[4] ? 1 : 0]);
    }
    return { t: "cards", c: msg.c.toLowerCase(), cards };
  }
  if (msg.t === "move") {
    const d = msg.drag, cur = msg.cur;
    const drag = Array.isArray(d) && isIndex(d[0]) && d.length === 5 && d.slice(1).every(isNum) ? d.slice() : null;
    if (d != null && !drag) return null;
    const c = Array.isArray(cur) && cur.length === 2 && cur.every(isNum) ? cur.slice() : null;
    if (cur != null && !c) return null;
    return { t: "move", drag, cur: c };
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

export function attachRoom(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.maxPayload });
  const peers = new Map(); // ws -> { id, c, cards, drag, cur, tokens, last, alive }

  const others = (except, data) => {
    for (const [ws] of peers) if (ws !== except && ws.readyState === ws.OPEN) ws.send(data);
  };

  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url, "http://x").pathname;
    if (path !== "/room" || !sameOrigin(req) || peers.size >= LIMITS.maxPeers) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => join(ws));
  });

  function join(ws) {
    const me = { id: randomBytes(6).toString("base64url"), c: null, cards: [], drag: null, cur: null,
      tokens: LIMITS.burst, last: Date.now(), alive: true };
    const snapshot = {};
    for (const p of peers.values()) if (p.c) snapshot[p.id] = { c: p.c, cards: p.cards, drag: p.drag, cur: p.cur };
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
        me.cards = msg.cards;
        others(ws, JSON.stringify({ t: "cards", id: me.id, c: me.c, cards: me.cards }));
      } else if (me.c) {
        me.drag = msg.drag;
        me.cur = msg.cur;
        others(ws, JSON.stringify({ t: "move", id: me.id, drag: me.drag, cur: me.cur }));
      }
    });
    ws.on("error", () => {}); // e.g. an oversized message; the socket closes, and nothing is logged
    ws.on("close", () => {
      peers.delete(ws);
      if (me.c) others(ws, JSON.stringify({ t: "leave", id: me.id }));
    });
  }

  // Drop connections that stopped answering.
  const timer = setInterval(() => {
    for (const [ws, p] of peers) {
      if (!p.alive) { ws.terminate(); continue; }
      p.alive = false;
      ws.ping();
    }
  }, LIMITS.pingMs);
  timer.unref();
  server.on("close", () => clearInterval(timer));

  return { wss, peers };
}
