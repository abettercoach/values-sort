// Editing a deck together (server/edit.js), and a deck put back after a restart (server/decks.js).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { createDecks } from "./decks.js";
import { attachEdit } from "./edit.js";
import { attachRoom } from "./room.js";

const PUBLIC = fileURLToPath(new URL("../public", import.meta.url));
const DECK = JSON.parse(readFileSync(PUBLIC + "/decks/default.json", "utf8"));
const decks = createDecks(PUBLIC);
const server = createServer((req, res) => res.end());
const room = attachRoom(server, { hasDeck: decks.has });
const changed = [];
attachEdit(server, decks, (id) => { changed.push(id); room.deckChanged(id); });

let port;
before(() => new Promise((ok) => server.listen(0, () => ((port = server.address().port), ok()))));
after(() => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok); }));

function client(path) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin: `http://127.0.0.1:${port}` });
  const inbox = [], waiting = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d), w = waiting.findIndex((x) => x.t === m.t);
    if (w >= 0) waiting.splice(w, 1)[0].ok(m); else inbox.push(m);
  });
  const next = (t, ms = 2000) => new Promise((ok, fail) => {
    const i = inbox.findIndex((m) => m.t === t);
    if (i >= 0) return ok(inbox.splice(i, 1)[0]);
    const timer = setTimeout(() => fail(new Error(`no ${t} message`)), ms);
    waiting.push({ t, ok: (m) => (clearTimeout(timer), ok(m)) });
  });
  const closed = new Promise((ok) => ws.on("close", (code) => ok(code)));
  const send = (m) => ws.send(JSON.stringify(m));
  const opened = new Promise((ok, fail) => { ws.on("open", ok); ws.on("error", fail); });
  return { ws, next, send, opened, closed };
}

test("two editors with the key: a change reaches the other, and the deck's board is told", async () => {
  const { id, key } = decks.publish(JSON.stringify({ ...DECK, name: "Made up" }));
  const a = client("/edit/" + id), b = client("/edit/" + id), board = client("/room/" + id);
  await Promise.all([a.opened, b.opened, board.opened]);
  a.send({ t: "join", key }); b.send({ t: "join", key });
  const ha = await a.next("hello"), hb = await b.next("hello");
  assert.equal(ha.v, 0); assert.equal(hb.deck.name, "Made up");
  a.send({ t: "here", c: "#336699", at: "v001" });
  assert.deepEqual((({ c, at }) => ({ c, at }))(await b.next("here")), { c: "#336699", at: "v001" });

  a.send({ t: "deck", base: 0, deck: { ...ha.deck, name: "Renamed" } });
  assert.equal((await a.next("ok")).v, 1);
  const got = await b.next("deck");
  assert.equal(got.v, 1); assert.equal(got.deck.name, "Renamed");
  await board.next("deck");
  assert.equal(JSON.parse(decks.get(id)).name, "Renamed");
  assert.deepEqual(changed, [id]);

  // b changes the version it had: stale, with the latest to merge.
  b.send({ t: "deck", base: 0, deck: { ...hb.deck, line: "b's line" } });
  const st = await b.next("stale");
  assert.equal(st.v, 1); assert.equal(st.deck.name, "Renamed");
  for (const c of [a, b, board]) c.ws.close();
});

test("a wrong key closes the socket, and nothing changes", async () => {
  const { id } = decks.publish(JSON.stringify(DECK));
  const c = client("/edit/" + id); await c.opened;
  c.send({ t: "join", key: "not-the-key-not-the-key" });
  assert.equal(await c.closed, 4003);
});

test("a deck the server lost is put back, under its id and key, by its creator's browser", async () => {
  const id = "lostdeck", key = "a-key-the-editor-still-has-1234";
  assert.equal(decks.get(id), null);
  assert.deepEqual(decks.update(id, key, JSON.stringify(DECK)), { id });
  assert.ok(decks.owns(id, key));
  assert.equal(decks.update(id, "someone-elses-key-xxxxxxxx", JSON.stringify(DECK)).status, 403);
  assert.equal(decks.update("default", key, JSON.stringify(DECK)).status, 404); // built-in decks: never
});

test("the edit key: an editor's change the creator's rules allow goes through; one they don't is refused", async () => {
  const locked = { ...DECK, values: DECK.values.map((x, i) => (i === 0 ? { ...x, locked: true } : x)) };
  const { id, key } = decks.publish(JSON.stringify(locked));
  assert.equal(decks.editors(id, "wrong-key-wrong-key-wrong").status, 403);
  const { editKey } = decks.editors(id, key);
  assert.equal(decks.role(id, key), "owner");
  assert.equal(decks.role(id, editKey), "editor");
  const e = client("/edit/" + id); await e.opened;
  e.send({ t: "join", key: editKey });
  const h = await e.next("hello");
  assert.equal(h.role, "editor");
  assert.equal(h.deck.values[0].locked, true);

  // Allowed: a word on an unlocked card, and hiding it.
  const ok = structuredClone(h.deck); ok.values[1].word = "changed"; ok.values[1].hidden = true;
  e.send({ t: "deck", base: 0, deck: ok });
  assert.equal((await e.next("ok")).v, 1);
  // Refused: removing a card; changing the locked one; unlocking it.
  const cur = JSON.parse(decks.get(id));
  for (const bad of [
    { ...cur, values: cur.values.slice(1) },
    { ...cur, values: cur.values.map((x, i) => (i === 0 ? { ...x, word: "mine now" } : x)) },
    { ...cur, values: cur.values.map((x, i) => (i === 0 ? { ...x, locked: undefined } : x)) },
  ]) {
    e.send({ t: "deck", base: 1, deck: bad });
    const r = await e.next("refused");
    assert.equal(r.deck.values[0].word, cur.values[0].word);
  }
  assert.equal(JSON.parse(decks.get(id)).values.length, cur.values.length);
  // A new edit key: the old one no longer works.
  decks.editors(id, key);
  assert.equal(decks.role(id, editKey), null);
  e.ws.close();
});
