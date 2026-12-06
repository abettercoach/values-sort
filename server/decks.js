// The decks the server knows: the ones that ship in public/decks/ (default.json and so on). A deck
// has a board at /play/<id> and a room at /room/<id>; its file is /decks/<id>.json.
// Nothing here is about players (AGENTS.md hard rule 3).

import { readdirSync } from "node:fs";

/** A deck's id, as it appears in URLs. */
export const DECK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** @param {string} dir The folder of built-in decks (public/decks). */
export function createDecks(dir) {
  const builtIn = new Set();
  try {
    for (const f of readdirSync(dir)) {
      const id = f.endsWith(".json") ? f.slice(0, -5) : "";
      if (DECK_ID.test(id)) builtIn.add(id);
    }
  } catch {} // no folder: no decks
  return {
    /** True when a deck with this id exists. */
    has: (id) => typeof id === "string" && builtIn.has(id),
  };
}
