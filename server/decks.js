// The decks the server knows: the ones that ship in public/decks/ (default.json and so on) and the
// public decks makers have published. A deck has a board at /play/<id> and a room at /room/<id>.
//
// PROTOTYPE: published decks live in memory and are gone when the server restarts. The owner
// approved this for the prototype; a privacy discussion comes before any release (AGENTS.md rule 3).
// What is kept per published deck: the checked deck file and a hash of its key. Nothing about who
// published it or when: no ids, IP addresses or timestamps, and nothing is logged.
//
// The API, JSON, same-origin only for anything that writes:
//   GET    /decks            → { decks: [{ id, name, line, language, values, press, cover, builtIn }] }
//                              built-in decks first, then published ones, newest first
//   GET    /decks/<id>.json  → the deck file (public/deck.mjs)
//   POST   /decks            body: a deck file → 201 { id, key }   the key is shown once; the maker's
//                              browser keeps it, and it's the only way to change the deck later
//   PUT    /decks/<id>       Authorization: Bearer <key>, body: a deck file → 200 { id }
//   DELETE /decks/<id>       Authorization: Bearer <key> → 204
//   POST   /decks/<id>/editors  Authorization: Bearer <key> → 200 { editKey }   PROTOTYPE (edit together): a
//                              second key, for the people editing with the creator (server/edit.js); a new
//                              one each time, so the old edit links stop working. A deck put back after a
//                              restart (PUT with the creator's key) takes its edit key in X-Edit-Key.
// Errors: { errors: [{ path, message }] } with 400 (not a deck), 403 (wrong key or another site),
// 404, 413 (too big), 429 (too many publishes just now), 507 (the server holds all it will).

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { parseDeck, dealt, LIMITS as DECK_LIMITS } from "../public/deck.mjs";

/** A deck's id, as it appears in URLs. */
export const DECK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const LIMITS = {
  decks: 200, // published decks held at once
  totalBytes: 64_000_000, // all published deck files together
  bodyBytes: DECK_LIMITS.bytes, // one request's body
  publishesPerMinute: 30, // new decks, from everyone together (per-person limits would mean keeping IPs)
};

// Published ids: 8 characters, no look-alikes (0/o, 1/l/i).
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const newId = () => Array.from(randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join("");
const hash = (key) => createHash("sha256").update(key).digest();

/** What decks are checked against: riso.strands' ink and paper names and its artwork parser. */
function pressEnv(publicDir) {
  // The artwork build carries a text shaper (HarfBuzz) that wants these as it loads; nothing here shapes type.
  const ctx = {};
  ctx.globalThis = ctx;
  createContext(ctx);
  for (const f of ["riso-strands.js", "riso-strands-artwork.js"]) runInContext(readFileSync(join(publicDir, f), "utf8"), ctx);
  return { artwork: ctx.riso.artwork, inks: Object.keys(ctx.riso.inks), papers: Object.keys(ctx.riso.papers) };
}

const summary = (id, deck, builtIn) => ({
  id, name: deck.name, line: deck.line, language: deck.language, values: dealt(deck).length,
  press: deck.press, cover: deck.cover, builtIn,
});

/**
 * @param {string} publicDir The site's folder: built-in decks are in its decks/ folder.
 * @param {{ limits?: Partial<typeof LIMITS> }} [options]
 */
export function createDecks(publicDir, options = {}) {
  const limits = { ...LIMITS, ...options.limits };
  const env = pressEnv(publicDir);
  const builtIn = new Map(); // id -> summary (their files are served from public/decks/)
  try {
    for (const f of readdirSync(join(publicDir, "decks"))) {
      const id = f.endsWith(".json") ? f.slice(0, -5) : "";
      if (!DECK_ID.test(id)) continue;
      const { deck } = parseDeck(readFileSync(join(publicDir, "decks", f), "utf8"), env);
      if (deck) builtIn.set(id, summary(id, deck, true));
    }
  } catch {} // no folder: no built-in decks
  const published = new Map(); // id -> { json, summary, keyHash }, oldest first
  const gone = new Set(); // ids taken down since the server started: never put back by an editor
  let bytes = 0;
  let tokens = limits.publishesPerMinute, last = Date.now();

  const check = (text) => {
    const { deck, errors } = parseDeck(text, env, { untrusted: true });
    return deck ? { deck, json: JSON.stringify(deck) } : { errors };
  };
  const owns = (id, key) => {
    const d = published.get(id);
    return !!d && typeof key === "string" && key.length > 0 && timingSafeEqual(d.keyHash, hash(key));
  };

  return {
    /** True when a deck with this id exists. */
    has: (id) => typeof id === "string" && (builtIn.has(id) || published.has(id)),
    /** A published deck's file as JSON text, or null (built-in decks are files in public/decks/). */
    get: (id) => published.get(id)?.json ?? null,
    list: () => [...builtIn.values(), ...[...published.values()].map((d) => d.summary).reverse()],
    /** Publishes a new deck: { id, key }, or { status, errors }. */
    publish(text, again = null) {
      const now = Date.now();
      tokens = Math.min(limits.publishesPerMinute, tokens + ((now - last) / 60_000) * limits.publishesPerMinute);
      last = now;
      if (tokens < 1) return { status: 429, errors: [{ path: "", message: "too many decks published just now; try again in a minute" }] };
      const r = check(text);
      if (r.errors) return { status: 400, errors: r.errors };
      if (published.size >= limits.decks || bytes + r.json.length > limits.totalBytes) return { status: 507, errors: [{ path: "", message: "the server holds all the decks it will" }] };
      tokens -= 1;
      let id = again?.id;
      if (!id) do id = newId(); while (builtIn.has(id) || published.has(id));
      const key = again?.key ?? randomBytes(24).toString("base64url");
      published.set(id, { json: r.json, summary: summary(id, r.deck, false), keyHash: hash(key), editHash: again?.editKey ? hash(again.editKey) : null });
      bytes += r.json.length;
      return { id, key };
    },
    /** True when `key` is this published deck's key. */
    owns,
    /** A deck file checked as the server checks them: { deck, json } or { errors }. */
    parse: (text) => check(text),
    /** Who a key makes you: "owner" (the deck's key), "editor" (its edit key), or null. */
    role(id, key) {
      const d = published.get(id);
      if (!d || typeof key !== "string" || !key) return null;
      if (owns(id, key)) return "owner";
      return d.editHash && timingSafeEqual(d.editHash, hash(key)) ? "editor" : null;
    },
    /** A new edit key for a deck, with its key: { editKey }, or { status, errors }. */
    editors(id, key) {
      if (!published.has(id)) return { status: 404, errors: [{ path: "", message: "there's no published deck here" }] };
      if (!owns(id, key)) return { status: 403, errors: [{ path: "", message: "that isn't this deck's key" }] };
      const editKey = randomBytes(24).toString("base64url");
      published.get(id).editHash = hash(editKey);
      return { editKey };
    },
    /** Replaces a published deck with a checked deck file (the caller has checked who may): { id } or { status, errors }. */
    replace(id, text) {
      const d = published.get(id);
      if (!d) return { status: 404, errors: [{ path: "", message: "there's no published deck here" }] };
      const r = check(text);
      if (r.errors) return { status: 400, errors: r.errors };
      if (bytes - d.json.length + r.json.length > limits.totalBytes) return { status: 507, errors: [{ path: "", message: "the server holds all the decks it will" }] };
      bytes += r.json.length - d.json.length;
      d.json = r.json; d.summary = summary(id, r.deck, false);
      return { id };
    },
    /** Replaces a published deck, with its key: { id }, or { status, errors }. PROTOTYPE (edit together):
     *  a deck the server no longer has (it restarted) is put back by the first editor who still has it,
     *  under its old id and key. */
    update(id, key, text, editKey = null) {
      if (!published.has(id)) {
        if (builtIn.has(id) || gone.has(id) || !DECK_ID.test(id) || typeof key !== "string" || key.length < 20) return { status: 404, errors: [{ path: "", message: "there's no published deck here" }] };
        const r = this.publish(text, { id, key, editKey: typeof editKey === "string" && editKey.length >= 20 ? editKey : null });
        return r.errors ? r : { id };
      }
      if (!owns(id, key)) return { status: 403, errors: [{ path: "", message: "that isn't this deck's key" }] };
      return this.replace(id, text);
    },
    /** Takes a published deck down, with its key: {}, or { status, errors }. */
    remove(id, key) {
      if (!published.has(id)) return { status: 404, errors: [{ path: "", message: "there's no published deck here" }] };
      if (!owns(id, key)) return { status: 403, errors: [{ path: "", message: "that isn't this deck's key" }] };
      bytes -= published.get(id).json.length;
      published.delete(id);
      gone.add(id);
      return {};
    },
  };
}

/** Same-origin only: other sites can't publish through a visitor's browser. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function body(req, max) {
  return new Promise((ok) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      // Too big: the rest is read and dropped so the sender gets the answer; far too big, it's cut off.
      if (size > max) { chunks.length = 0; if (size > 4 * max) { ok(null); req.destroy(); } } else chunks.push(c);
    });
    req.on("end", () => ok(size > max ? null : Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => ok(null));
  });
}

/**
 * Answers the deck API. Returns false when the request isn't for it (the static server takes over:
 * built-in decks are files).
 * @param {ReturnType<typeof createDecks>} decks
 * @param {(res: import("node:http").ServerResponse, status: number, value?: any, head?: boolean) => void} json
 *   Sends a JSON answer: a value, or JSON text as it is.
 */
export async function handleDecks(decks, req, res, pathname, json) {
  const ed = /^\/decks\/([^/]+)\/editors$/.exec(pathname);
  if (ed) {
    if (req.method !== "POST") return false;
    if (!sameOrigin(req)) return json(res, 403, { errors: [{ path: "", message: "decks are published from this site only" }] }), true;
    const r = decks.editors(ed[1], /^Bearer (.+)$/.exec(req.headers.authorization || "")?.[1]);
    return json(res, r.errors ? r.status : 200, r.errors ? { errors: r.errors } : r), true;
  }
  const m = /^\/decks(?:\/([^/]+))?$/.exec(pathname);
  if (!m) return false;
  const name = m[1];
  const read = req.method === "GET" || req.method === "HEAD";
  if (name === undefined) {
    if (read) return json(res, 200, { decks: decks.list() }), true;
    if (req.method !== "POST") return false;
  } else if (read) {
    const text = name.endsWith(".json") ? decks.get(name.slice(0, -5)) : null;
    if (text === null) return false;
    return json(res, 200, text, req.method === "HEAD"), true;
  } else if (req.method !== "PUT" && req.method !== "DELETE") return false;

  const fail = (status, message) => (json(res, status, { errors: [{ path: "", message }] }), true);
  if (!sameOrigin(req)) return fail(403, "decks are published from this site only");
  const key = /^Bearer (.+)$/.exec(req.headers.authorization || "")?.[1];
  if (req.method === "DELETE") {
    const r = decks.remove(name, key);
    return json(res, r.errors ? r.status : 204, r.errors ? { errors: r.errors } : undefined), true;
  }
  const text = await body(req, LIMITS.bodyBytes);
  if (text === null) return fail(413, `bigger than ${LIMITS.bodyBytes} bytes`);
  const r = req.method === "POST" ? decks.publish(text) : decks.update(name, key, text, req.headers["x-edit-key"] || null);
  if (r.errors) return json(res, r.status, { errors: r.errors }), true;
  return json(res, req.method === "POST" ? 201 : 200, r), true;
}
