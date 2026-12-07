import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createServer } from "node:http";
import { attachRoom, clean, LIMITS } from "./room.js";

// The relay on a bare server that knows two decks.
const server = createServer((req, res) => res.end());
attachRoom(server, { hasDeck: (id) => id === "default" || id === "other" });

let port;
before(() => new Promise((ok) => server.listen(0, () => ((port = server.address().port), ok()))));
after(() => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok); }));

// A test client that queues what it receives.
function client(origin = `http://127.0.0.1:${port}`, path = "/room/default") {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin });
  const inbox = [], waiting = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    const w = waiting.findIndex((x) => x.match(m));
    if (w >= 0) waiting.splice(w, 1)[0].ok(m); else inbox.push(m);
  });
  const next = (t, ms = 1000) => new Promise((ok, fail) => {
    const i = inbox.findIndex((m) => m.t === t);
    if (i >= 0) return ok(inbox.splice(i, 1)[0]);
    const timer = setTimeout(() => fail(new Error(`no ${t} message`)), ms);
    waiting.push({ match: (m) => m.t === t, ok: (m) => (clearTimeout(timer), ok(m)) });
  });
  const none = (t, ms = 150) => new Promise((ok, fail) => setTimeout(() =>
    inbox.some((m) => m.t === t) ? fail(new Error(`unexpected ${t}`)) : ok(), ms));
  const send = (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m));
  const opened = new Promise((ok, fail) => { ws.on("open", ok); ws.on("error", fail); });
  return { ws, next, none, send, opened };
}

const CARDS = { t: "cards", c: "#FF48B0", cards: [["v003", 10, 20, 5, 1], ["v007", -40.5, 60, 0, 0]] };

test("two players see each other's cards, moves and leaving", async () => {
  const a = client(); await a.opened;
  assert.deepEqual((await a.next("hello")).peers, {});
  a.send(CARDS);

  const b = client(); await b.opened;
  const hello = await b.next("hello");
  const [id] = Object.keys(hello.peers);
  assert.deepEqual(hello.peers[id], { c: "#ff48b0", cards: CARDS.cards, memos: [], drag: null, cur: null });

  b.send({ t: "cards", c: "#00aa88", cards: [] });
  const bc = await a.next("cards");
  assert.equal(bc.c, "#00aa88");

  a.send({ t: "move", drag: ["v003", 1, 2, 0.5, 10], cur: [5, 6] });
  assert.deepEqual(await b.next("move"), { t: "move", id, drag: ["v003", 1, 2, 0.5, 10], group: null, cur: [5, 6] });

  a.ws.close();
  assert.deepEqual(await b.next("leave"), { t: "leave", id });
  b.ws.close();
});

test("malformed messages are dropped, not relayed", async () => {
  const a = client(); await a.opened; await a.next("hello");
  const b = client(); await b.opened; await b.next("hello");
  for (const bad of ["not json", { t: "cards", c: "red", cards: [] }, { t: "cards", c: "#ffffff", cards: [[3, 0, 0, 0]] }, { t: "cards", c: "#ffffff", cards: [["no spaces", 0, 0, 0]] },
    { t: "move", drag: ["v001", "x", 0, 1, 0], cur: null }, { t: "shout", text: "hi" }]) a.send(bad);
  await b.none("cards"); await b.none("move");
  a.ws.close(); b.ws.close();
});

test("moves before any cards are ignored (no ink yet)", async () => {
  const a = client(); await a.opened; await a.next("hello");
  const b = client(); await b.opened; await b.next("hello");
  a.send({ t: "move", drag: null, cur: [1, 1] });
  await b.none("move");
  a.ws.close(); b.ws.close();
});

test("oversized messages close the sender's connection", async () => {
  const a = client(); await a.opened; await a.next("hello");
  const closed = new Promise((ok) => a.ws.on("close", ok));
  a.send("x".repeat(LIMITS.maxPayload + 1));
  await closed;
});

test("other sites can't open the room", async () => {
  const a = client("https://evil.example");
  await assert.rejects(a.opened);
});

test("each deck has its own room", async () => {
  const a = client(); await a.opened; await a.next("hello");
  a.send(CARDS);
  const b = client(undefined, "/room/other"); await b.opened;
  assert.deepEqual((await b.next("hello")).peers, {});
  a.send({ t: "move", drag: null, cur: [1, 1] });
  await b.none("move");
  b.send({ t: "cards", c: "#00aa88", cards: [] });
  await a.none("cards");
  a.ws.close();
  await b.none("leave");
  b.ws.close();
});

test("there's no room without a deck", async () => {
  for (const path of ["/room", "/room/", "/room/nope", "/room/default/x", "/other"]) {
    await assert.rejects(client(undefined, path).opened, path);
  }
});

test("clean() rounds out the protocol", () => {
  assert.equal(clean({ t: "cards", c: "#abcdef", cards: new Array(LIMITS.maxCards + 1).fill(["v001", 0, 0, 0, 0]) }), null);
  assert.deepEqual(clean({ t: "move", drag: null, cur: null }), { t: "move", drag: null, group: null, cur: null });
  assert.deepEqual(clean({ t: "cards", c: "#ABCDEF", cards: [["v001", 1, 2, 3, "yes"]] }), { t: "cards", c: "#abcdef", cards: [["v001", 1, 2, 3, 1]], memos: [] });
  // notes carry their place and the shape of their lines, never words; a group move, its offset and members
  const memo = [10, 20, 5, 24, [1, 0.5], 1];
  assert.deepEqual(clean({ t: "cards", c: "#abcdef", cards: [], memos: [memo] }).memos, [memo]);
  assert.equal(clean({ t: "cards", c: "#abcdef", cards: [], memos: [[10, 20, 5, 24, ["words"], 1]] }), null);
  assert.deepEqual(clean({ t: "move", drag: null, group: [3, 4, ["v001"], [0]], cur: null }).group, [3, 4, ["v001"], [0]]);
});
