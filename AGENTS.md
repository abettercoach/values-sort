# AGENTS.md

This is the onboarding doc for **any** AI coding agent (Claude, Codex, Cursor, local models)
and for humans. Keep it short. If a fact is load-bearing, it belongs here or in a doc linked
from here, not in one tool's private memory.

## What values-sort is
A free values card sort that several people play at once on one shared riso board. Coaches use it
with their clients, and anyone can use it on their own. The look is risograph printing done live
on the GPU by riso.strands.

Start with `HANDOFF.md` (how the prototype works, and the multiplayer seam to replace).
Current design: `docs/architecture.md` · Decisions: `docs/decisions/` ·
How we work: `docs/process/working-agreement.md`

## Hard rules
1. **The shared room is public by design.** Everyone on the site sees everyone's cards and
   cursors. The landing page must say so before anyone plays. Don't weaken or hide that notice.
2. **No identity.** No accounts, analytics, tracking, or third-party scripts that profile people.
   Nothing a player sorts is tied to who they are. A player's deck lives in their own browser.
3. **Our server stores and logs nothing about players.** Presence lives in memory and clears when
   a player leaves; no messages, ids, IP addresses or sort data in our logs. The host's request
   logs (IP, browser; Railway keeps them up to 90 days, see #3) are disclosed on the landing page
   (#11). Any server-side storage, saving, or new way to share results needs a privacy discussion
   with the owner first.
4. **No real client data** in the repo, issues, commits, or PRs. Test data is made up.
5. **Licenses before public.** The repo stays private until the font licenses are confirmed for
   a public repo (M0). Keep `riso-strands-NOTICE.md` next to every copy of `riso-strands.js` (the
   Exploriso ink spectra ship by permission, MIT; riso-colors is MIT). Never add third-party data,
   fonts, or assets without a stated license that allows it.
6. **Never read the Keychain or print tokens.** `GH_TOKEN` comes from the owner's shell.
   No secrets in the repo, issues, commits, or PRs.
7. **Ask before deciding** anything in the working agreement's "Owner decides" list
   (interfaces, schemas, new dependencies, UX flows, player-facing copy, process changes).
8. Don't push, open or close issues, or change GitHub settings unless the task says to.
9. **project-seed changes only as a PR**, and never merge one. The owner reviews and merges.

## Workflow
- Work is tracked in **GitHub Issues** (milestones = roadmap phases). One issue → one branch
  (`feat/<issue#>-short-name`) → small commits → PR into `main`.
- Labels (`.github/labels.txt`): one `type:` and one `area:` per issue; `ready` when it's clear
  enough to start; `needs-owner` while waiting on an owner decision or check.
- Before calling something done, run `just check` and show how you verified the acceptance
  criteria. List any manual checks that only the owner can do.
- End each work session with a handoff comment on the issue: state, open questions, next step.
- End each milestone with a demo and a retro (`docs/process/retros.md`).

## Environment
Tool versions are pinned in `mise.toml` (ADR-0002): only what the deployed app needs (Node), since
Railway's builder installs everything in it. Dev tools (gh, direnv, just) are in
`mise.development.toml`, turned on by `.miserc.toml` and kept out of builds by `.dockerignore`. First-time setup: `docs/process/dev-setup.md`.
GitHub access and tokens: `docs/process/github-setup.md`.

Hosting is one Railway service (ADR-0003): it serves `public/` (static, no build) and runs our own
WebSocket relay. `main` deploys to production; every PR gets a preview environment with its own
link and its own room. Give the owner the preview link to check a PR on real devices.

## Commands
Every command is a `just` recipe (`justfile`). Tools come from mise (`mise.toml`, `mise.development.toml`).

| Command | What |
|---|---|
| `just setup` | Install dependencies from `package-lock.json` |
| `just dev` | Run the server (`server/index.js`) at http://localhost:8000 |
| `just check` | Lint + typecheck + all tests. **Run before calling anything done.** |
| `just test` / `just test-browser` / `just lint` / `just typecheck` | The parts of `check`. `test-browser` runs the maker in headless Chromium (`test/browser/`), locally only: CI runs `just check-ci` (everything else). Lint (`tools/check.mjs`): JSON parses, JS and `index.html` scripts compile, Node pins match. No typecheck yet. |
| `just labels` | Create or update the GitHub labels |

New dependencies: pin exact versions, and only versions published at least 7 days ago.

## Repo map
| Path | What |
|---|---|
| `server/index.js` | The Node server: serves `public/`, each deck's board at `/play/<deck>`, and `/healthz`. Logs no requests. |
| `server/room.js` | The shared rooms, one per deck: WebSocket relay at `/room/<deck>`, protocol at the top of the file. Memory only, logs nothing. |
| `server/decks.js` | The decks the server knows: the files in `public/decks/`, and published decks (prototype: in memory). API at the top of the file. |
| `public/` | The site: static files, no build |
| `public/index.html` | Riso Room (canvas + press) in "play" mode |
| `public/play.js` | The game: pile, dragging, halos, cursors, popups, finish, saving, `playConnect()` |
| `public/riso-strands.js` | The older riso press, with `?engine=beta`: riso.strands 0.2.0-beta.5, vendored from its release zip (credits in `riso-strands-NOTICE.md`: its NOTICE.md and ARTWORK-NOTICE.md) |
| `public/riso-strands-runs/` | riso.strands' side release 0.3.0-runs.10, vendored from its release zip with the same notices: the default on the board and in the maker (`?engine=beta` for 0.2.0-beta.5) (placements kept as separations). Prototype: kept or dropped |
| `public/p5.min.js` | p5.js 2.4.0, vendored unmodified (LGPL-2.1: `p5-LICENSE.txt`, `p5-NOTICE.md`); `p5-quiet.js` keeps it from fetching translations from its CDN |
| `public/print-fonts.js` | The fonts the press shapes and prints glyph by glyph (`riso.artwork`'s `fonts`): cards.json's own and the Latin files in `fonts-ofl/` |
| `public/cards.json` / `public/scenes.json` | Card designs, swatches, press settings / landing, pile, help, end card |
| `public/fonts/` | Zorzal, Sato and TAN Meringue (commercial web licenses) |
| `public/fonts-ofl/` | Free fonts the cards use, self-hosted (SIL OFL; licenses in each folder) |
| `public/boil.js` | The boil levels a deck sets (off, subtle, full): one table for the board and the maker's card editor |
| `public/instruction-art.js` | Instruction cards as artwork (heading, blocks with their size, alignment, spacing and bold and italic words, underlined tips; made smaller when there is too much): one file for the board and the maker, so they print the same |
| `public/riso-strands-artwork.js` | riso.strands' artwork package, vendored with the press |
| `public/built-in-cards.json` | The instruction cards every deck ends with, as a deck file; edited in the maker at `/make#built-in`, then saved as a file here |
| `public/deck.mjs` / `public/decks/` | The deck file format and checker (browser and Node) / decks, the stand-in default |
| `public/make.html` / `public/make*.mjs` | The deck maker (`/make`): home (`make.mjs`), the deck screen (`make-deck.mjs`), its press (`make-print.mjs`), your decks in the browser (`make-store.mjs`), the card editor (`make-editor.mjs`, its changes to a card in `make-card-edit.mjs`), the word on a card (`make-word.mjs`), drag to reorder (`make-reorder.mjs`), bold and italic words on instruction cards (`make-marks.mjs`) |
| `public/compare.html` | Development page: the room's renderer and riso.artwork side by side |
| `test/` | Tests for `public/` modules (`node --test`); `test/browser/` drives the maker in a real browser (playwright-core) |
| `reference/` | The full Riso Room editor, UI sketches, and the 117-card deck board (not deployed) |
| `tools/` | Dev scripts (`check.mjs` for `just lint`; `convert-artwork.mjs`, `build-deck.mjs` build the decks) |
| `HANDOFF.md` | How the prototype works and what comes next |
| `docs/architecture.md` | Current design (living; updated with each accepted ADR) |
| `docs/decisions/` | ADRs (numbered, short; accepted ADRs are not edited, only superseded) |
| `docs/process/` | Working agreement, retros, setup guides |
| `.github/` | Issue and PR templates, CI |
