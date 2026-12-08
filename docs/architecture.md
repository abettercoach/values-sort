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
| `public/riso-strands.js` | JS (WebGL) | The riso press: riso.strands 0.2.0-beta.3, vendored; the room sets `press.view` from its camera | #4 |
| `server/index.js` | Node 26 (built-ins only) | Serves `public/` (and `/fonts/` from `FONTS_DIR` if set), `/healthz`; logs no requests | ADR-0003, #3 |
| `server/room.js` | Node + `ws` 8.23.0 | The shared rooms at `/room/<deck>`: one room per deck (prototype branch; on `main`, one room at `/room`); validates, rate-limits and forwards presence; same-origin only; memory only, logs nothing | ADR-0003, #10 |
| Hosting | Railway (Hobby) | One service; Postgres later for M2 | ADR-0003 |

## Data

- **Per player, in their browser:** `G2.me = { color, order, placed, savedAt }` in `localStorage`
  under `values-sort-1`.
- **Presence (shared, in memory only, via the relay):** `{ c, cards, drag, cur }`, see `HANDOFF.md`.
  On the wire (#10): `cards` only when it changes, `move` (`drag`, `cur`) at most 30/s; the
  protocol is at the top of `server/room.js`. Ink only: no names. Nothing about players is
  stored server-side (AGENTS.md hard rule 3).
- **Content:** `public/cards.json` (11 card designs, swatches, press settings) and
  `public/scenes.json`, generated from the boards in `reference/boards/`.
