# ADR-NNNN: An anonymous library of card versions

- **Status:** Proposed
- **Deciders:** Owner
- **Milestone:** M2: Make and edit cards

The number is assigned at merge (see `README.md`). Until then, call this "the library ADR".

## Context
M2 adds a card editor and a **library**: every version of each value that players chose to share,
plus new values. That means storing what players make on our server, so hard rule 3 needs a
privacy discussion first. This ADR is that discussion, written down. It's checked against
`docs/privacy.md`.

What the owner asked for:
- A shared library, **anonymous even to the operator**: no way to link a card to an IP, a time, or
  another card by the same person. Anything else about a player is kept, at most, in their own
  browser.
- Players can **get back what they own** (their cards, and the right to remove them) without
  weakening that.

What can link a card to a person, given that Railway logs the IP of every request for up to 90
days:
- **Timing.** "IP X sent something at 14:02" plus "a card appeared at 14:02".
- **IDs in URLs.** A removal link like `/remove/abc123`, or a browser fetching `/cards/abc123`.
- **Order and counts.** Sequential IDs, insertion order, timestamps, play counts.

## Options

| | Named library (the handoff's sketches: "by Fede") | Local only, share by link | **Anonymous library** |
|---|---|---|---|
| A shared library | Yes | No | Yes |
| Card ↔ person | Stored | Nothing stored | Not stored, and designed against |
| Recovery | Accounts | Backup file | Key held by the player |
| Fits the owner's aim | No (needs identity) | No (no library) | Yes |

Stronger versions of the anonymous library, for later:
- **Oblivious HTTP relay** (RFC 9458), run by another company. The relay sees the IP but not the
  card, and our server sees the card but not the IP. This closes the last link the operator could
  see. It costs a commercial relay (Cloudflare, Fastly; terms not checked).
- **Attested hosting.** It proves which code runs, but it needs a different host. Too heavy for
  now.

## Decision
**An anonymous library.**

1. **Uploads go over the room's WebSocket.** Our relay already logs nothing, and Railway's log
   shows only that an IP connected, not that it shared.
2. **The server stores a card and nothing about who sent it.** It keeps the word, the drawing, a
   tag, and a removal hash. It keeps no time, IP, session, browser, or sequential ID. IDs are
   random.
3. **New cards go live in batches.** Waiting cards sit in an unordered pile and are published
   together, shuffled, once a day. A card could have come from anyone who played since the last
   batch.
4. **The library is one file**, for each value or for the whole deck. Fetching it never reveals
   which versions a player uses.
5. **No play counts, no "most played".** Versions are shown in a fixed shuffled order. The deck
   choices are "my version", "the original", or "a random one each game".
6. **Recovery with a key only the player holds.**
   - Created on the first play and shown once as a phrase or a file. The browser derives separate
     keys from it (HKDF): one for tags, one for removal.
   - **Tags:** each shared card carries a random nonce `n` and `tag = HMAC(tagKey, n)`. Without the
     key, tags look random and can't be linked to each other. With the key, the browser checks the
     library it already downloads. The server is never asked "which cards are mine?".
   - **Removal:** `secret = HMAC(removeKey, n)`. The server stores only `SHA-256(secret)`. A removal
     request goes over the WebSocket, never in a URL.
   - **Private cards and the deck:** a backup file the player downloads and restores. Nothing goes
     to the server.
   - **Later:** a passkey with the PRF extension can hold the key and sync it through the
     player's own password manager.

## Continuity and sharing with a coach
A player's key and data travel as files the player saves. The server never learns who anyone is.

- **Loading a saved file happens only in the browser.** Nothing from it is sent to the server,
  so there's no pseudonymous account linking a player's visits or IPs.
- **Each export has its own purpose**, chosen by the player:

  | Export | Contains | The holder can |
  |---|---|---|
  | My file | The key and everything | Restore everything; find and remove the player's shared cards |
  | Sealed backup (for a coach to keep) | The same, locked with a passphrase only the player knows | Store it and hand it back, not read it |
  | Share with my coach | A snapshot the player picks (a sort, some cards, notes), with no key | Read it; not find other cards or act as the player |

- **The site doesn't send exports anywhere.** Players send them through a channel they trust.
  Tying a snapshot to a client happens only in the coach's own records, never on the server and
  never in this repo (hard rule 4).
- **Later, maybe:** a coach view that opens several snapshots in the coach's browser to compare
  them. It would be local only, with nothing uploaded. Its interface and flow are owner decisions.

## Consequences
- **Server storage arrives** (Postgres on Railway, ADR-0003). It has no timestamp columns, IDs are
  random, and the pending pile is read back unordered. Postgres must not log statements or
  parameters, including on errors. Railway's database backups keep removed cards until those
  backups expire. Check the backup retention and say it in the share dialog.
- **New interfaces** (owner decisions, in the M2 issues): the upload and removal messages on
  `/room`, the library file format, and the recovery key format (a word list would be a new
  dependency).
- **The card maker sketches change:** versions carry no names or play counts. The share dialog
  says "it shows up within a day" and explains the recovery key. There's a new "your recovery key"
  view.
- **Player-facing limits** for the landing page and share dialog: the operator could technically
  see the IP of someone sharing, and the code doesn't record it; with few players a batch is a
  small crowd; a lost key without a backup can't be recovered.
- **Hard rule 3** is amended to allow this library on these terms and no others. Any other
  server-side storage still needs its own discussion.

## Open questions
- **Moderation:** does the owner review the pending pile before each batch? The owner would see
  only cards, never who made them.
- **Batch size:** should a batch wait for a minimum number of cards (say five, or up to a week)?
  The crowd that matters is the people who uploaded, not the number of cards, so this only helps
  partly.
- **Batch time:** a fixed daily time (UTC), or the moment the owner approves?
