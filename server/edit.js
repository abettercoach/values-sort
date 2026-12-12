// Editing a public deck together (the maker, "edit together"). PROTOTYPE, not for main until the
// privacy discussion (AGENTS.md rule 3): it passes a deck's contents between the people holding its
// key. Like the rooms, it lives in memory, logs nothing, and keeps no ids, IPs or messages; the deck
// itself is the published one (server/decks.js), replaced with each change.
//
// Protocol, JSON over one WebSocket at /edit/<deck id>:
//   client → server  { t: "join", key }                 first: the deck's key (its creator) or its edit key (from the edit link)
//                    { t: "deck", base: v, deck }      a change: the whole deck, made from version v
//                    { t: "here", c, at }              my colour, and the card I have open (or null)
//   server → client  { t: "hello", v, deck, role, peers: { id: { c, at } } }    on a good key; role "owner" or "editor"
//                    { t: "refused", v, deck, message }   an editor's change the creator's rules don't allow
//                                                      (deck-merge.mjs editorRefusal): take this deck instead
//                    { t: "ok", v }                    your change is version v
//                    { t: "stale", v, deck }           someone changed it first: merge with this, send again
//                    { t: "deck", v, deck }            someone else's change
//                    { t: "here", id, c, at } · { t: "leave", id }
//   A wrong key, or a deck that isn't public, closes the socket (4003, 4004).

import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { LIMITS as DECK_LIMITS } from "./decks.js";
import { editorRefusal } from "../public/deck-merge.mjs";

export const LIMITS = {
  maxPayload: DECK_LIMITS.bodyBytes + 1024,
  maxPeers: 20, // editing one deck at once
  ratePerSecond: 20,
  burst: 40,
  pingMs: 30_000,
};

const COLOR = /^#[0-9a-f]{6}$/i;
const AT = /^(cover|ins:\d{1,3}|[A-Za-z0-9_-]{1,40})$/;

function sameOrigin(req) {
  try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
}

/**
 * @param {import("node:http").Server} server
 * @param {ReturnType<import("./decks.js").createDecks>} decks
 * @param {(id: string) => void} [onChange] a deck changed (its boards reload it)
 */
export function attachEdit(server, decks, onChange = () => {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.maxPayload });
  const rooms = new Map(); // deck id -> { v, peers: Map(ws -> { id, c, at, tokens, last, alive, in }) }

  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url, "http://x").pathname;
    if (!path.startsWith("/edit/")) return;
    const id = path.slice("/edit/".length);
    if (decks.get(id) === null || !sameOrigin(req) || (rooms.get(id)?.peers.size ?? 0) >= LIMITS.maxPeers) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => join(ws, id));
  });

  function join(ws, id) {
    const me = { id: randomBytes(6).toString("base64url"), c: null, at: null, tokens: LIMITS.burst, last: Date.now(), alive: true, in: false };
    let room = null;
    const others = (data) => { for (const [w, p] of room.peers) if (w !== ws && p.in && w.readyState === w.OPEN) w.send(data); };
    let role = null;

    ws.on("pong", () => (me.alive = true));
    ws.on("message", (raw, binary) => {
      const now = Date.now();
      me.tokens = Math.min(LIMITS.burst, me.tokens + ((now - me.last) / 1000) * LIMITS.ratePerSecond);
      me.last = now;
      if (me.tokens < 1) return me.tokens < -LIMITS.burst ? ws.terminate() : void (me.tokens -= 1);
      me.tokens -= 1;
      if (binary) return;
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== "object") return;

      if (!me.in) {
        if (msg.t !== "join" || typeof msg.key !== "string") return ws.close(4003);
        role = decks.role(id, msg.key);
        if (!role) return ws.close(decks.get(id) === null ? 4004 : 4003);
        room = rooms.get(id) ?? { v: 0, peers: new Map() };
        rooms.set(id, room);
        room.peers.set(ws, me);
        me.in = true;
        const peers = {};
        for (const p of room.peers.values()) if (p !== me && p.c) peers[p.id] = { c: p.c, at: p.at };
        return ws.send(JSON.stringify({ t: "hello", v: room.v, deck: JSON.parse(decks.get(id)), role, peers }));
      }
      if (msg.t === "here") {
        me.c = typeof msg.c === "string" && COLOR.test(msg.c) ? msg.c.toLowerCase() : null;
        me.at = typeof msg.at === "string" && AT.test(msg.at) ? msg.at : null;
        if (me.c) others(JSON.stringify({ t: "here", id: me.id, c: me.c, at: me.at }));
      } else if (msg.t === "deck") {
        const text = decks.get(id);
        if (text === null) return ws.close(4004);
        if (msg.base !== room.v) return ws.send(JSON.stringify({ t: "stale", v: room.v, deck: JSON.parse(text) }));
        const next = decks.parse(JSON.stringify(msg.deck));
        if (next.errors) return ws.send(JSON.stringify({ t: "error", errors: next.errors.slice(0, 3) }));
        if (role === "editor") {
          const why = editorRefusal(JSON.parse(text), next.deck);
          if (why) return ws.send(JSON.stringify({ t: "refused", v: room.v, deck: JSON.parse(text), message: why }));
        }
        const r = decks.replace(id, next.json);
        if (r.errors) return ws.send(JSON.stringify({ t: "error", errors: r.errors.slice(0, 3) }));
        room.v++;
        ws.send(JSON.stringify({ t: "ok", v: room.v }));
        others(JSON.stringify({ t: "deck", v: room.v, deck: JSON.parse(decks.get(id)) }));
        onChange(id);
      }
    });
    ws.on("error", () => {});
    ws.on("close", () => {
      if (!room) return;
      room.peers.delete(ws);
      if (!room.peers.size && rooms.get(id) === room) rooms.delete(id);
      else if (me.c) others(JSON.stringify({ t: "leave", id: me.id }));
    });
  }

  const timer = setInterval(() => {
    for (const room of rooms.values()) for (const [ws, p] of room.peers) {
      if (!p.alive) { ws.terminate(); continue; }
      p.alive = false;
      ws.ping();
    }
  }, LIMITS.pingMs);
  timer.unref();
  server.on("close", () => clearInterval(timer));
  return { wss, rooms };
}
