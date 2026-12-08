# Values Sort: handoff

Written 30 Nov 2026, at the end of the session that built the playtest MVP inside claude.ai. This is
everything the next session needs to move it to its own repo, host it on Vercel, and keep going.

## Current state (6 December 2026): the deck-first prototype

**Read this first.** The rest of this file describes the original playtest prototype, which is still how
`main` works.

### Branches (all local; nothing below is pushed or merged yet)

They stack, each on the one before:

| Branch | What it adds | Status |
|---|---|---|
| `chore/4-riso-strands-beta` | riso.strands **0.2.0-beta.3** vendored (`public/` and `reference/`, with `riso-strands-NOTICE.md`); the room drives `press.view`; the game's print is pinned to the screen; phones print at quality `"normal"` | Ready for a PR (closes #4); owner's go-ahead needed to push |
| `feat/artwork-renderer` | The game drawn through **riso-strands-artwork** (`public/riso-strands-artwork.js`); cards as artwork in `public/deck.json` (`tools/convert-artwork.mjs`); free fonts self-hosted in `public/fonts-ofl/` (OFL); `public/compare.html` shows both renderers side by side | Behind `?art=1` on that branch |
| `prototype/deck-maker-player` | The deck file and the new player landing (below). Artwork is the default here; `?art=0` falls back to the room's renderer | The owner's design branch for a presentation; some of it won't ship |

### The deck file (`public/deck.mjs`, version 0)

One JSON format for the maker, the server and the player: name, line, language, press (names only: inks,
paper, screens, drums, texture), cover (artwork), instruction cards (text and list blocks, plus tips:
phrase and text), values (`id`, `word`, `meaning`, `hidden`, `card` as artwork). The deck only names fonts,
inks and papers; the app supplies them (no font files, no images). `parseDeck(json, env, { untrusted })`
checks it in the browser and in Node; tests in `test/deck.test.js`. The stand-in default deck is
`public/decks/default.json`, built from today's cards by `tools/build-deck.mjs` (the owner will supply the
real one). The same script writes `public/decks/blue-pink.json`: the same deck in blue and fluorescent pink,
a second stand-in at `/play/blue-pink` to show a deck in its own press. When `deck.mjs` changes, bump `DECK_MODULE_VERSION` in `play.js` (browsers cache modules).

### One board per deck (prototype branch)

- **Addresses:** `/play/<deck id>` is a deck's board (the game's page; `<base href="/">` keeps its files
  loading from the root). `/` is the default deck's board, the same as `/play/default`. The deck's file is
  `/decks/<id>.json`; an id is lowercase letters, digits and hyphens, up to 40. An unknown deck is a 404.
- **Server:** `server/decks.js` knows the decks that exist (the files in `public/decks/` and the published
  ones); `server/room.js` keeps one room per deck at `/room/<id>`, only for decks that exist. A room holds up to
  200 players, all rooms together 2,000; a card list holds up to 300 cards (the deck format's limit).
- **Game:** `DECK_ID` comes from the address. Drawn as artwork, the game deals the deck file's values
  (`dealt()`: hidden ones left out) and prints in the deck's press (`deckPress`: the deck's inks, paper,
  screens, drums and texture over the room's settings from `cards.json`). Any deck but the default is read
  as untrusted. `cards.json` still supplies the swatches, the fonts, the rest of the press, and the cards
  for `?art=0` (default deck only).
- **Your sort** is saved per deck: `values-sort-1` for the default deck (as before), `values-sort-1:<id>`
  for any other.
- **Cards are named by value id** in saved sorts (`by: "id"`) and in the room's messages, so a deck can be
  published again while people play it: on reload, values the deck dropped leave your sort and new ones are
  shuffled into your pile; a player on an older copy doesn't see cards their copy lacks. In memory the game
  still uses places in the dealt list (`deckIndex()` translates). Sorts saved the old way are still read.

### The server keeps public decks (prototype branch, `server/decks.js`)

The owner's decisions (6 Dec): a published deck gets a random 8-character id; the maker's browser keeps a
key that updates it at the same link; every published deck is listed.

- `GET /decks` lists built-in decks, then published ones, newest first (id, name, line, language, number
  of values dealt, press, cover). `GET /decks/<id>.json` is the deck file. `POST /decks` publishes and
  answers `{ id, key }`; `PUT` and `DELETE /decks/<id>` need `Authorization: Bearer <key>`. Writes are
  same-origin only. The full list of answers is at the top of the file.
- Decks are checked with `parseDeck(…, { untrusted: true })` in Node (riso.strands loaded in a `vm`
  context for its ink names and artwork parser), so unknown fields are dropped.
- **In memory:** published decks are gone when the server restarts, and every deploy restarts it. The
  maker should keep its own copy and be able to publish again (the id will be new).
- Kept per deck: the checked file and a hash of its key. No timestamps, ids or addresses of who published.
  Limits: 200 decks, 64 MB together, 2 MB each, 30 new decks a minute from everyone together (a limit per
  person would mean keeping IP addresses).
- Before any release (rule 3): the privacy discussion, where decks are stored, and what to do about
  deck text that names people or is abusive (anyone can publish, and the list is public).
- Nothing in the page calls the API yet: the maker (step 3) is its first user.

### The player landing (prototype branch, `public/play.js`)

- **Page:** one dusty pass of black, printed on a drum the app adds after the deck's own (`landingDrum` in
  `index.html`), so no card prints on it and every deck behaves alike. The board's cards fade in and out in
  step with it (`cardInk`); the card in hand, the deck and cards put down during the landing stay at full ink.
- **Instruction pile:** the deck's cover and instruction cards, square, stacked in the middle, read by
  moving them. Their edge is the exact inverse of a value card's (`insStock`). The landing has its own
  camera (`G2.lcam`): pan and zoom move only the pile; the board's camera stays put.
- **Into play:** the value deck peeks from the bottom-right corner and rises on hover; dragging the first card
  thins the black and flies the instruction cards into the button by how far it goes (springs back before
  halfway). The bottom-left button (a little pile in a circle) toggles back to the landing.
- **Tooltips:** tip phrases are underlined (`instructionArt`, `wrapLines`); hovering opens the tip as a card
  in the emptiest, best balanced spot (`tipGeom`, weights in `TIP_WEIGHTS`), with an arrow pinned to the
  phrase that inverts what it crosses (`arrowArt`); hidden while a card is dragged. Two rules always hold
  (`tipGeom`): a tip is placed once, when it opens, clear of the box around its phrase (`phraseBox`), so it is
  never under the pointer and never moves with it; then it stays in place on the landing, panning and
  zooming with the instruction cards (zoomed in, only its edge may be on screen: zoom out to read it).

### Workarounds to remember

- `play.js` overrides `riso.artwork`'s `darkest()` so the landing drum never counts as the darkest drum
  (asked of the engine as a public option).
- Paper objects get `knockout: true` in conversion, to clear every drum as the room's Paper did.
- The game waits for its own `@font-face` fonts before creating `riso.artwork` (subset files need
  `unicode-range`, which the package's `fonts` option doesn't take).

### Working on it

- `just dev`, then http://localhost:8000. **Restart the server after changing `server/`**; files in `public/`
  only need a reload. A private window starts without a saved sort.
- Engine updates come as a release zip the owner copies into the repo folder (agents can't reach the
  riso.strands repo). Unpack it outside the repo, copy the builds over, delete the zip, reconvert the deck.
- Check visual changes in a browser (headless Chromium from Playwright's cache works for screenshots), and
  compare renderers with `compare.html`.
- The owner decides UX, copy and schemas (AGENTS.md rule 7): propose, sketch, then build what's approved.

### Next, in order

1. ~~One board per deck: the game at `/play/<deck>`, a room per deck on the relay.~~ Done (above).
2. ~~The server keeps public decks (publish, list, fetch), in memory for the prototype.~~ Done (above). The
   owner approved this for the prototype; a privacy discussion comes before any release (rule 3).
3. The maker: home (your decks, public decks), deck view, the press panel with a live reprint, publish and
   "Play this deck". **Home and the deck screen are built** (`/make`; storyboards "the maker's home" and "a deck in
   the maker" on the owner's board). `make.mjs` home and routing (`#deck/<local id>`, `#public/<id>`),
   `make-deck.mjs` the deck screen, `make-print.mjs` the one hidden press that prints every still,
   `make-store.mjs` your decks in this browser (`values-sort-maker-1`). The deck screen: select a value
   to edit word, meaning, hidden; drag to reorder; new value (a plain card of its word); the press
   panel reprints the cards; public (POST/PUT/DELETE /decks, the key kept in this browser); … rename,
   save a deck file, delete; someone else's deck with "make my copy". "play this deck" opens your deck
   alone at `/play/default?try=<local id>` (play.js reads it from the maker's storage; no room). Not yet:
   the card editor (double-click a card or "edit card" says it comes next), editing instruction cards,
   the standard instruction cards.
   **Paused here (6 Dec 2026)** for engine questions. Checked headless only: no phone, Safari or touch
   yet. Rough edges: while dragging, the floating card can cover the drop bar; on a deck tried alone the
   board's "You have company" landing text still shows; a renamed designed card keeps its own type
   (only plain cards follow their word).
4. The maker: cover and instruction card editing, and the two standard instruction cards (#2 and the
   last; their text is the owner's to write, and they link to the maker).
5. The card editor: a full editor (the owner's decision), the Riso Room editor (`reference/riso-room.html`)
   cut down to one card. Storyboard first, and an engine check. Proposed way in (not yet approved): double-click
   a card or "edit card" in the strip; the card grows out of the grid to the middle, the grid and band
   fade, the editor's toolbars come in around it; "‹ values" or Escape shrinks it back into its place,
   reprinted. The owner's earlier idea, which they weren't sure of: value cards on neutral paper with black toolbars,
   instruction cards the other way round.

Open: do returning visitors mid-sort open on the landing or on their board; on touch, does the first touch
on the peeking deck raise it.

## What it is

A values card sort that several people play at once on one shared riso board. Each player sorts
their own deck of value cards into piles (Yes, Maybe, No), reconsiders the Shoulds, and double-clicks
the values that "wake them up in the morning". Everyone sees everyone's cards and cursors, each in
that player's own riso ink. The look is real risograph printing done live on the GPU by
riso.strands (four black passes on natural paper).

The playtest version ran at https://claude.ai/artifact/NQRsiHnrMqxuT1CF4vJvNh (private to the owner).
It is being moved off claude.ai because there only members of the owner's organization can join.

## Decisions already made (by the owner)

- Host on **Vercel**, deployed from **GitHub**.
- **No accounts.** People join by link; a player's deck lives in their browser.
- Its own repo, made with the project-seed template (see "Starting the repo" below).
- Each player gets a random riso ink from a fixed palette of 12; their ink is used for their cursor
  as others see it, for the halo around their cards, and for the halo of cards they double-click.
- Players can't move each other's cards (for now). Everyone shares one infinite board.
- The landing page is the instructions. The game starts when you drag the first card off the pile;
  the instructions fade into the board and the card shrinks from pile size to board size. `?` or
  the ¿? button brings the instructions back; Escape or dragging another card hides them.
- "continue to finish" frames the cards you marked beside a reflection prompt; "start over"
  (asks for a second click) reshuffles the deck.

## What is in this folder

```
public/                 the site, as deployed: static files, no build step
  index.html            Riso Room (the canvas + press) in "play" mode, editor hidden
  play.js               the game: pile, dragging, halos, cursors, popups, finish, saving, sharing
  riso-strands.js       the riso press: riso.strands 0.2.0-beta.3, vendored from its release zip
  riso-strands-NOTICE.md  credits for its ink data (Exploriso, riso-colors)
  cards.json            the 11 card designs, the swatches and the press settings
  scenes.json           the landing page, pile, help button and end card, from the sketches
  fonts/                Zorzal and Sato (the owner's own font files)
reference/
  riso-room.html        the full Riso Room editor (open it to edit cards; see below)
  riso-strands.js       the press it needs, next to it
  boards/card-sort-sketches.json   the UI sketches: Prompting, Card sort, editor views
  boards/blank-deck-117.json       the deck board: cards 001–011 designed, 012–117 blank
  sketch_editor.py      how the three editor sketches were generated
```

`public/` runs as is: serve it with any static server (`python3 -m http.server` inside `public/`)
and open it. Deploy it to Vercel as a static site with `public/` as the output directory; there is
no build.

## How it works

- `index.html` is the whole Riso Room. `window.ROOM_PRESET = "play"` makes it skip its own board and
  editor UI and call `startPlay()` and `playConnect()` from `play.js`.
- `play.js` owns the board's contents. Every frame it rebuilds `S.objects` (the room's object list)
  in drawing order: other players' cards, yours, the pinned layers (landing page, pile, popups, help
  button, end card), then the card in your hand. The room's press prints whatever is in `S.objects`.
- A card is a clipping frame (rounded, turned with the card), a paper back slightly larger than the
  card, the design's objects, and a printed edge. Designs are in card units (360 × 360) and are
  scaled and turned into place (`placeCard`).
- Halos and cursors are drawn on the overlay canvas, not printed: the four drums stay black.
- Your state is `G2.me = { color, order, placed: { i: { x, y, rot, z, hl } }, savedAt }`. It saves to
  `localStorage` under `values-sort-1`.

### The one seam to replace: `playConnect()`

Inside claude.ai the game used the platform's `room` capability (live presence, like a WebSocket)
and `db` (per-person storage). Outside claude.ai `window.claude` doesn't exist, so `playConnect()`
returns early and the game is single-player with browser storage. That's how it runs now.

Multiplayer needs one thing put back: a channel where each player publishes their **presence** and
hears everyone else's. Presence is one small object per player, sent about 30 times a second while
dragging:

```js
{ c: "#ff48b0",                       // their ink
  cards: [[i, x, y, rot, hl], ...],   // their placed cards (hl = 1 if double-clicked)
  drag: [i, x, y, scale, rot] | null, // the card in their hand
  cur: [x, y] }                       // their cursor, in board units
```

`share()` sends yours; the `onPeers` handler in `playConnect()` turns everyone else's into
`G2.others` (keyed by connection, with `by`, `color`, `cards`, `drag`, `cur`) and calls
`assemble()`. Names for cursors came from claude.ai accounts; with no accounts, add a typed nickname
to presence (and a field on the landing page) or show no names.

**Vercel can't hold WebSockets itself** (its functions are short-lived). Pair it with a hosted
realtime service. Candidates, all with free tiers and a presence feature that matches the shape
above: Supabase Realtime (presence channels, plus a Postgres database for the later library of card
versions), Liveblocks, Ably, or PartyKit. Recommendation: **Supabase**, because the next features
(library of versions, new values, submitted exercises) need a database anyway, and one service
covers both. This is a new dependency, so it's the owner's call.

A room is a channel name. Use one shared board to start, or a code in the URL hash (`#abc`) so
groups can play apart.

## Open items

Copy still to write (drafts by Claude are in `play.js`, `TIPS` / `COMPANY` / `REFLECTION`):
- the "Maybe" popup;
- the "you have company!" popup;
- the reflection prompt on the finish view.
The owner wrote Yes, No, Should and the "wake you up" copy.

Known limits:
- Others' cards show only while they're connected (presence clears when someone leaves). If cards
  should stay on the board, store each player's placed cards server-side too.
- No pinch-zoom on phones yet (one finger drags and pans). Zoom is blocked while the instructions
  are up, on purpose.
- Rendering: the press is WebGL; it's been tested in Chromium. Check Safari and a phone early.

## What comes next (in the owner's order)

1. **Off claude.ai** (this handoff): repo, Vercel, realtime. Then real playtests.
2. **Make or edit cards.** One card at a time, using what Riso Room does but tighter. Sketches:
   `reference/boards/card-sort-sketches.json`, frames "Make a card · editor", "Versions of a value",
   "A new value". A person can make their own version of a value; the site keeps a library of all
   versions of each value; a person can add a value word that doesn't exist yet.
3. **More exercises.** The 1-2-3 instructions are the default; players should be able to draw from a
   pool of slightly different values-sorting exercises (daily ones, say), or submit their own.

## Editing the cards

Open `reference/riso-room.html` (served from `reference/` with a static server) and use Board ›
Open to load `boards/blank-deck-117.json`. Cards are the frames "001 …" to "117 …". To refresh the
game's deck after editing, regenerate `public/cards.json`: for each frame, every object whose `in`
is that frame's id (or that sits inside it), with coordinates made relative to the frame's
top-left; drop the "Label" group. The swatches and press settings come from the same board.

## Licenses: check before the site is public

- `riso-strands.js` includes measured ink spectra from the Exploriso colour profiles, redistributed
  under MIT by permission of Studio Tillack Knöll (2026), and ink data from riso-colors (MIT). Both
  credits are in `riso-strands-NOTICE.md`, which stays next to every copy of the press.
- Zorzal and Sato are the owner's font files. Check their licenses allow web embedding before the
  site is public.
- p5.js loads from jsDelivr (LGPL); Google Fonts faces are OFL.

## Starting the repo

See README.md.
