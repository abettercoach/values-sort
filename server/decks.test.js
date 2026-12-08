// The public decks: publish, list, fetch, update and take down (server/decks.js).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { server } from "./index.js";
import { createDecks, LIMITS } from "./decks.js";

const PUBLIC = fileURLToPath(new URL("../public", import.meta.url));
const DEFAULT = readFileSync(PUBLIC + "/decks/default.json", "utf8");
const renamed = (name) => JSON.stringify({ ...JSON.parse(DEFAULT), name });

let base;
before(() => new Promise((ok) => server.listen(0, () => ((base = `http://127.0.0.1:${server.address().port}`), ok()))));
after(() => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok); }));

const call = (method, path, { body, key, origin = base } = {}) =>
  fetch(base + path, { method, body, headers: { ...(origin && { Origin: origin }), ...(key && { Authorization: "Bearer " + key }) } });

test("a published deck gets an id and a key, a board, and a place in the list", async () => {
  const r = await call("POST", "/decks", { body: renamed("Made up deck") });
  assert.equal(r.status, 201);
  const { id, key } = await r.json();
  assert.match(id, /^[a-z2-9]{8}$/);
  assert.ok(key.length >= 32);

  const file = await fetch(`${base}/decks/${id}.json`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get("content-type"), /application\/json/);
  assert.equal((await file.json()).name, "Made up deck");
  assert.equal((await fetch(`${base}/play/${id}`)).status, 200);

  const { decks } = await (await fetch(base + "/decks")).json();
  assert.deepEqual(decks.map((d) => [d.id, d.name, d.builtIn]), [["blue-pink", "Values Sort, blue and pink", true], ["default", "what matters", true], [id, "Made up deck", false]]);
  assert.equal(decks[2].values, 12);
  assert.ok(decks[2].cover && decks[2].press);
  assert.ok(!JSON.stringify(decks).includes(key));

  assert.equal((await call("DELETE", `/decks/${id}`, { key })).status, 204);
});

test("only the key changes or takes down a deck", async () => {
  const { id, key } = await (await call("POST", "/decks", { body: renamed("First") })).json();
  for (const bad of [undefined, "nope", key + "x"]) {
    assert.equal((await call("PUT", `/decks/${id}`, { body: renamed("Taken"), key: bad })).status, 403);
    assert.equal((await call("DELETE", `/decks/${id}`, { key: bad })).status, 403);
  }
  assert.equal((await (await fetch(`${base}/decks/${id}.json`)).json()).name, "First");

  const r = await call("PUT", `/decks/${id}`, { body: renamed("Second"), key });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { id });
  assert.equal((await (await fetch(`${base}/decks/${id}.json`)).json()).name, "Second");

  assert.equal((await call("DELETE", `/decks/${id}`, { key })).status, 204);
  assert.equal((await fetch(`${base}/decks/${id}.json`)).status, 404);
  assert.equal((await fetch(`${base}/play/${id}`)).status, 404);
  assert.equal((await call("PUT", `/decks/${id}`, { body: renamed("Back"), key })).status, 404);
});

test("what isn't a deck is refused, with where it's wrong", async () => {
  const bad = JSON.parse(DEFAULT);
  bad.values[2].word = "";
  bad.press.inks[0] = "octarine";
  const r = await call("POST", "/decks", { body: JSON.stringify(bad) });
  assert.equal(r.status, 400);
  assert.deepEqual((await r.json()).errors.map((e) => e.path).sort(), ["press.inks[0]", "values[2].word"]);
  assert.equal((await call("POST", "/decks", { body: "not json" })).status, 400);
  assert.equal((await call("POST", "/decks", { body: "x".repeat(LIMITS.bodyBytes + 1) })).status, 413);
});

test("fields the format doesn't know are dropped from a published deck", async () => {
  const { id, key } = await (await call("POST", "/decks", { body: JSON.stringify({ ...JSON.parse(DEFAULT), author: "someone", email: "made-up@example.com" }) })).json();
  const kept = await (await fetch(`${base}/decks/${id}.json`)).json();
  assert.ok(!("author" in kept) && !("email" in kept));
  await call("DELETE", `/decks/${id}`, { key });
});

test("other sites can't publish, change or take down decks; built-in decks can't be changed", async () => {
  for (const origin of ["https://evil.example", null]) {
    assert.equal((await call("POST", "/decks", { body: DEFAULT, origin })).status, 403);
  }
  assert.equal((await call("PUT", "/decks/default", { body: DEFAULT, key: "x" })).status, 404);
  assert.equal((await call("DELETE", "/decks/default", { key: "x" })).status, 404);
  assert.equal((await fetch(base + "/decks/default.json")).status, 200);
  assert.equal((await call("PATCH", "/decks")).status, 405);
});

test("the store has limits: how many decks, and how fast", () => {
  const few = createDecks(PUBLIC, { limits: { decks: 2 } });
  assert.ok(few.publish(DEFAULT).id);
  const second = few.publish(DEFAULT);
  assert.equal(few.publish(DEFAULT).status, 507);
  assert.deepEqual(few.remove(second.id, second.key), {});
  assert.ok(few.publish(DEFAULT).id);

  const slow = createDecks(PUBLIC, { limits: { publishesPerMinute: 2 } });
  assert.ok(slow.publish(DEFAULT).id);
  assert.ok(slow.publish(DEFAULT).id);
  assert.equal(slow.publish(DEFAULT).status, 429);

  const small = createDecks(PUBLIC, { limits: { totalBytes: DEFAULT.length + 1000 } });
  assert.ok(small.publish(DEFAULT).id);
  assert.equal(small.publish(DEFAULT).status, 507);
});
