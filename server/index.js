// values-sort server: serves the static site in public/, each deck's board at /play/<deck> and the
// deck maker at /make, keeps the public decks (/decks, server/decks.js), and runs the rooms'
// WebSocket relay at /room/<deck>
// (ADR-0003, server/room.js).
//
// Privacy (AGENTS.md hard rule 3): this server logs no requests and stores nothing about
// players. The only log line is the startup message.

import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { attachRoom } from "./room.js";
import { attachEdit } from "./edit.js";
import { createDecks, handleDecks } from "./decks.js";

const ROOT = resolve(fileURLToPath(new URL("../public", import.meta.url)));
// Licensed fonts can live outside the repo: set FONTS_DIR to serve /fonts/ from there.
const FONTS = resolve(process.env.FONTS_DIR || join(ROOT, "fonts"));
const PORT = Number(process.env.PORT) || 8000;
export const decks = createDecks(ROOT);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".otf": "font/otf",
  ".woff2": "font/woff2",
};

const HEADERS = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

// Map a URL path to a file inside `base`, or null if it would leave `base`.
function inside(base, urlPath) {
  const file = normalize(join(base, urlPath));
  return file === base || file.startsWith(base + sep) ? file : null;
}

function resolvePath(pathname) {
  // A deck's board is the game's page; the page reads the deck's id from its address.
  if (pathname.startsWith("/play/")) return decks.has(pathname.slice("/play/".length)) ? join(ROOT, "index.html") : null;
  if (pathname === "/make") return join(ROOT, "make.html"); // the deck maker
  if (pathname.startsWith("/fonts/")) return inside(FONTS, pathname.slice("/fonts".length));
  return inside(ROOT, pathname.endsWith("/") ? pathname + "index.html" : pathname);
}

function send(res, status, body) {
  res.writeHead(status, { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" });
  res.end(body);
}

/** Sends a JSON answer: a value, or JSON text as it is. Never cached: decks change. */
function sendJSON(res, status, value, head = false) {
  const text = value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value);
  res.writeHead(status, { ...HEADERS, "Cache-Control": "no-store", ...(text && { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text) }) });
  res.end(head ? undefined : text);
}

export const server = createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    return send(res, 400, "Bad request");
  }
  if (await handleDecks(decks, req, res, pathname, sendJSON)) return;
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");
  if (pathname === "/healthz") return send(res, 200, "ok");

  const file = resolvePath(pathname);
  if (!file) return send(res, 404, "Not found");

  let info;
  try {
    info = await stat(file);
  } catch {
    return send(res, 404, "Not found");
  }
  if (!info.isFile()) return send(res, 404, "Not found");

  const type = TYPES[extname(file).toLowerCase()] || "application/octet-stream";
  // Every file revalidates, so a deploy (or a local edit) shows up on the next load, never a mix of
  // old and new files. Unchanged files answer 304 with no body, so this stays cheap.
  const modified = new Date(Math.floor(info.mtimeMs / 1000) * 1000);
  const cache = { "Cache-Control": "no-cache", "Last-Modified": modified.toUTCString() };
  const since = Date.parse(req.headers["if-modified-since"] || "");
  if (!Number.isNaN(since) && modified.getTime() <= since) {
    res.writeHead(304, { ...HEADERS, ...cache });
    return res.end();
  }
  res.writeHead(200, { ...HEADERS, ...cache, "Content-Type": type, "Content-Length": info.size });
  if (req.method === "HEAD") return res.end();
  createReadStream(file).pipe(res);
});

const room = attachRoom(server, { hasDeck: decks.has });
attachEdit(server, decks, room.deckChanged);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`values-sort listening on port ${PORT}`));
}
