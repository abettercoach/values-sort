# Architecture

The current design, kept short. **Living doc:** any PR that accepts an ADR updates this file.
The *why* behind each part is in the linked ADR.

A static site with no build step, served from `public/` (Vercel, M0). The prototype is described
in `HANDOFF.md`. The realtime service for the shared room is not decided yet: see the M0 ADR issue.

## Pieces

| Piece | Language | Role | Decided in |
|---|---|---|---|
| `public/index.html` | HTML/JS | Riso Room in "play" mode: canvas, overlay, press | Prototype (HANDOFF.md) |
| `public/play.js` | JS | The game; rebuilds `S.objects` each frame; `playConnect()` is the realtime seam | Prototype |
| `public/riso-strands.js` | JS (WebGL) | The riso press (vendored build) | Prototype |
| Realtime presence | – | One small presence object per player, ~30/s while dragging | Not decided (M0 ADR) |

## Data

- **Per player, in their browser:** `G2.me = { color, order, placed, savedAt }` in `localStorage`
  under `values-sort-1`.
- **Presence (shared, in memory only):** `{ c, cards, drag, cur }`, see `HANDOFF.md`. Nothing about
  players is stored server-side (AGENTS.md hard rule 3).
- **Content:** `public/cards.json` (11 card designs, swatches, press settings) and
  `public/scenes.json`, generated from the boards in `reference/boards/`.
