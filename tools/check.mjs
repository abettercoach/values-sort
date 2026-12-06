// `just lint`: fast checks that catch a broken deploy before it ships (#6). Node built-ins only.
// - every JSON file in public/ and reference/boards/ parses
// - every JS file in server/ and public/ compiles (syntax only; nothing runs)
// - every inline <script> in public/index.html compiles
// - the Node version pinned in package.json matches mise.toml (Railway reads one, mise the other)

import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import vm from "node:vm";

const failures = [];
const fail = (what, err) => failures.push(`${what}: ${String(err?.message || err).split("\n")[0]}`);
const files = (dir, ext) => readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => join(dir, f));

let count = 0;
for (const f of [...files("public", ".json"), ...files("reference/boards", ".json")]) {
  count++;
  try { JSON.parse(readFileSync(f, "utf8")); } catch (e) { fail(f, e); }
}

// Server files are ES modules and public files are classic scripts: node --check handles both by
// the nearest package.json ("type": "module"), so public/ is checked as scripts below instead.
for (const f of files("server", ".js")) {
  count++;
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); } catch (e) { fail(f, e.stderr?.toString() || e); }
}
for (const f of files("public", ".js")) {
  count++;
  try { new vm.Script(readFileSync(f, "utf8"), { filename: f }); } catch (e) { fail(f, e); }
}
// public/*.mjs are ES modules shared by the browser and the server (the deck file's checker).
for (const f of files("public", ".mjs")) {
  count++;
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); } catch (e) { fail(f, e.stderr?.toString() || e); }
}

const html = readFileSync("public/index.html", "utf8");
const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
inline.forEach((m, n) => {
  count++;
  try { new vm.Script(m[1], { filename: `public/index.html <script> #${n + 1}` }); } catch (e) { fail(`public/index.html <script> #${n + 1}`, e); }
});

const pkg = JSON.parse(readFileSync("package.json", "utf8")).engines?.node;
const mise = readFileSync("mise.toml", "utf8").match(/^node = "(.*)"/m)?.[1];
count++;
if (!pkg || pkg !== mise) fail("Node pins", `package.json ${pkg}, mise.toml ${mise}`);

if (failures.length) {
  console.error(`lint: ${failures.length} problem(s)\n  ` + failures.join("\n  "));
  process.exit(1);
}
console.log(`lint: ${count} checks passed (JSON, JS syntax, index.html scripts, Node pins)`);
