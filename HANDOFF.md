# Values Sort: handoff

Written 30 Nov 2026, at the end of the session that built the playtest MVP inside claude.ai. This is
everything the next session needs to move it to its own repo, host it on Vercel, and keep going.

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
