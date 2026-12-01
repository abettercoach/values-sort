# Privacy principles

Values Sort asks people to share something vulnerable: what matters to them. The aim is to show
that people can connect over that online without being pooled or profiled.

The frame is **contextual integrity** (Helen Nissenbaum). Privacy isn't secrecy. It means
information flows the way the context it was shared in expects. A card shown in the room is meant
for the room, right now. It isn't meant to sit in a database tied to the person who made it.
Social media and medical records fail because they collapse contexts: everything ends up in one
profile, kept forever, visible to people outside the relationship.

These principles sit behind hard rules 1–3 in `AGENTS.md`. Every feature that sends, stores, or
shares player data is checked against them.

## Principles

1. **Can't, not won't.** Prefer designs where the server *can't* see or link player data over
   designs where it promises not to. That includes the owner and the maintainers. Where only a
   promise is possible, say so (principle 7).
2. **The player holds their story.** Decks, history, and the cards someone made live in their
   browser. Services are guests: they get what a feature needs, not a copy of everything. Players
   can get their things back with a key that only they hold, never through an account. Loading
   a saved key or file happens in the browser and sends nothing to the server.
3. **Unlinkable by default.** Nothing ties two things a player does together across contexts.
   There are no player IDs, no session IDs that last, and nothing that makes two shared cards
   look like they came from the same person.
4. **Sharing is a scoped choice.** Every new way to share says four things before anything leaves
   the browser: what leaves, who sees it, how to take it back, and when it ends.
5. **Metadata counts.** Encryption hides *what*, not *who*, *when*, or *how often*. IP addresses,
   timing, IDs in URLs, which files a browser fetches, sizes, and counts can each re-link a player
   to what they did. Design them out too.
6. **Forget by default.** Presence clears when a player leaves. Anything kept has a reason to be
   kept, and anything that can end (a share, a room) does end.
7. **Say the limits plainly.** Players should know what can't be protected, in plain words.

## What can see what today

| Who | Sees | Keeps |
|---|---|---|
| Other players in the room | Cards, colors, cursors, while both are there | Nothing (unless they screenshot) |
| Our relay (`server/room.js`) | The same, in memory | Nothing; logs nothing |
| Railway (the host) | The IP and browser of each request, including the WebSocket connection, not its messages | Up to 90 days (#3, #11) |
| The operator (owner, maintainers) | Railway's logs; anything the code could be changed to record | Only what the code records: nothing today |

## Limits

- **The operator runs the code.** The operator could change the server to record more. Once the
  repo is public, anyone can check what the code does. Proving which code is actually running
  would take attested hosting. Keeping uploads from the operator's view of IP addresses would take
  a relay run by someone else (Oblivious HTTP, RFC 9458). Neither is planned yet.
- **Few players, small crowd.** When few people play, little can hide in the crowd.
- **People.** Cryptography protects against systems, not against the people you share with. A
  card's words or drawing can also give its author away.
- **Browsers forget.** Data kept in the browser goes when browsing data is cleared, and a shared
  device can show it to someone else. Recovery keys help, but people lose keys.

## Checklist for a new feature

- What leaves the browser, and could the server read it?
- What lands in any log: ours, Railway's, or the database's?
- Could two things this feature records be tied to the same player, or to an IP, by timing,
  order, IDs, or size?
- Who can see it, how is it taken back, and when does it end?
- What's the plain-language limit to tell players?
- Does it store anything server-side? Then it needs the owner's privacy discussion (hard rule 3)
  and, if it's hard to undo, an ADR.
