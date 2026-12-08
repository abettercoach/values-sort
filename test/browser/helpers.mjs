// For the browser tests (`just test-browser`): our server on a free port, a headless Chromium with
// WebGL, and the deck maker opened on a fresh copy of the default deck.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { chromium } from "playwright-core";

const root = new URL("../../", import.meta.url).pathname;

const freePort = () => new Promise((ok, fail) => {
  const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }).on("error", fail);
});

/** Starts the server and a browser. Returns { url, browser, stop }. */
export async function start() {
  const port = await freePort();
  const server = spawn(process.execPath, ["server/index.js"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
  const url = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${url}/healthz`)).ok) break; } catch {}
    if (i > 100) throw new Error("the server didn't start");
    await new Promise((r) => setTimeout(r, 100));
  }
  // WebGL: the GPU on a Mac; SwiftShader (on the CPU) elsewhere, as on CI.
  const gl = process.platform === "darwin" ? ["--use-angle=metal"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  const browser = await chromium.launch({ args: [...gl, "--enable-webgl", "--ignore-gpu-blocklist"] });
  return { url, browser, stop: async () => { await browser.close(); server.kill(); } };
}

/** A fresh page (its own storage) with errors collected: page.errors. */
export async function newPage(browser) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  return page;
}

/** Opens the maker, makes a copy of the default deck and opens it. */
export async function openDefaultDeck(page, url) {
  await page.goto(`${url}/make`);
  await page.waitForSelector(".new");
  await page.hover(".new");
  await page.click(".new [data-kind=default]");
  await page.click("#yours .deck");
  await page.waitForSelector(".vcard.printed", { timeout: 30000 });
}

/** Opens the card editor on the nth value card (0 is the first value). */
export async function editValue(page, n) {
  await page.dblclick(`.vcard >> nth=${n}`);
  await page.waitForSelector("#editor:not([hidden])");
  await page.waitForTimeout(1200); // the press prints, fonts load
}

/** The deck as this browser saved it. */
export const savedDeck = (page) => page.evaluate(() => JSON.parse(localStorage["values-sort-maker-1"]).decks.at(-1).deck);

/** A point on the editor's card, in card units (0–360), on the page: through the editor's view. */
export async function cardPoint(page, x, y) {
  const b = await page.locator("#e-sheet").boundingBox();
  const [ox, oy, k] = (await page.getAttribute("#e-sheet", "data-view")).split(" ").map(Number);
  return { x: b.x + ox + x * k, y: b.y + oy + y * k };
}

/** The visible notice's title, if one is showing. */
export const notice = (page) => page.evaluate(() => { const n = document.getElementById("notice"); return n.hidden ? null : n.textContent.trim(); });

/** Waits for the editor's autosave to reach storage (the deck screen saves 300 ms after a change). */
export const saved = (page) => page.waitForTimeout(600);
