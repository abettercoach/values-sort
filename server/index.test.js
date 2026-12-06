import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { server } from "./index.js";

let base;
before(() => new Promise((ok) => server.listen(0, () => {
  base = `http://127.0.0.1:${server.address().port}`;
  ok();
})));
after(() => new Promise((ok) => server.close(ok)));

// Raw request so paths like /../ reach the server unnormalized.
function get(path, method = "GET") {
  return new Promise((ok, fail) => {
    const req = request(base + "/", { method, path }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("error", fail);
    req.end();
  });
}

test("serves the landing page with no-referrer and no caching", async () => {
  const r = await get("/");
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /text\/html/);
  assert.equal(r.headers["referrer-policy"], "no-referrer");
  assert.equal(r.headers["cache-control"], "no-cache");
});

test("serves the deck maker at /make", async () => {
  const r = await get("/make");
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /text\/html/);
  assert.match(r.body, /deck maker/);
});

test("serves JS, JSON and fonts with the right types", async () => {
  assert.match((await get("/play.js")).headers["content-type"], /text\/javascript/);
  assert.match((await get("/cards.json")).headers["content-type"], /application\/json/);
  assert.equal((await get("/fonts/Zorzal-Regular.otf", "HEAD")).headers["content-type"], "font/otf");
});

test("every file revalidates, and unchanged files answer 304", async () => {
  const r = await get("/play.js");
  assert.equal(r.headers["cache-control"], "no-cache");
  assert.ok(r.headers["last-modified"]);
  const again = await new Promise((ok, fail) => {
    const req = request(base + "/play.js", { headers: { "If-Modified-Since": r.headers["last-modified"] } }, (res) => { res.resume(); res.on("end", () => ok(res)); });
    req.on("error", fail); req.end();
  });
  assert.equal(again.statusCode, 304);
});

test("health check", async () => {
  const r = await get("/healthz");
  assert.equal(r.status, 200);
  assert.equal(r.body, "ok");
});

test("refuses paths outside public/", async () => {
  for (const p of ["/../package.json", "/%2e%2e/package.json", "/fonts/../../package.json", "/..%2fserver/index.js"]) {
    assert.equal((await get(p)).status, 404, p);
  }
});

test("a deck's board is the game's page; an unknown deck is not found", async () => {
  const r = await get("/play/default");
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /text\/html/);
  assert.match(r.body, /<base href="\/">/); // so the page's files load from the site's root
  for (const p of ["/play/nope", "/play/", "/play/default/", "/play/default.json", "/play/Default"]) {
    assert.equal((await get(p)).status, 404, p);
  }
});

test("missing files, folders and other methods", async () => {
  assert.equal((await get("/nope.js")).status, 404);
  assert.equal((await get("/fonts")).status, 404);
  assert.equal((await get("/", "POST")).status, 405);
});
