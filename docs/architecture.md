# Architecture

The current design, kept short. **Living doc:** any PR that accepts an ADR updates this file.
The *why* behind each part is in the linked ADR.

One Railway service (ADR-0003) serves `public/` as static files, with no build step, and runs our
own WebSocket relay for the shared room. The relay forwards each player's presence to the others
in the room and stores nothing (AGENTS.md hard rule 3). The prototype is described in `HANDOFF.md`.

## Pieces

| Piece | Language | Role | Decided in |
|---|---|---|---|
| `public/index.html` | HTML/JS | Riso Room in "play" mode: canvas, overlay, press | Prototype (HANDOFF.md) |
| `public/play.js` | JS | The game; rebuilds `S.objects` each frame; `playConnect()` is the realtime seam | Prototype |
| `public/riso-strands.js` | JS (WebGL) | The riso press (vendored build) | Prototype |
| `server/index.js` | Node 26 (built-ins only) | Serves `public/` (and `/fonts/` from `FONTS_DIR` if set), `/healthz`; logs no requests | ADR-0003, #3 |
| Relay (M1) | Node + `ws` | Added to `server/`: forwards presence within a room; keeps nothing after a player leaves | ADR-0003 |
| Hosting | Railway (Hobby) | One service; Postgres later for M2 | ADR-0003 |

## Data

- **Per player, in their browser:** `G2.me = { color, order, placed, savedAt }` in `localStorage`
  under `values-sort-1`.
- **Presence (shared, in memory only, via the relay):** `{ c, cards, drag, cur }`, see `HANDOFF.md`.
  M1 changes it so `cards` is sent only when it changes (ADR-0003). Nothing about players is
  stored server-side (AGENTS.md hard rule 3).
- **Content:** `public/cards.json` (11 card designs, swatches, press settings) and
  `public/scenes.json`, generated from the boards in `reference/boards/`.
