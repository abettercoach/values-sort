# ADR-0003: Hosting and realtime for the shared room

- **Status:** Proposed (number is provisional: renumber if another ADR lands first)
- **Deciders:** Owner
- **Issue:** #2

## Context
The game needs a channel behind `playConnect()` where each player publishes their presence and
hears everyone else's (`HANDOFF.md`, "The one seam to replace"). Vercel, the host chosen in the
handoff, can't hold WebSockets, so the choice of host and of realtime service go together.

**Traffic.** Presence is one object per player, `{ c, cards, drag, cur }`, sent about 30 times a
second while dragging. Every message fans out to every other player. Five players who drag a
third of the time produce about 50 sends a second, and about 200 deliveries a second. As the
handoff sends it, `cards` holds every placed card (up to 117), so a message can grow to a few KB.

**Constraints.** Hard rule 3: the server stores nothing about players, and logs keep no IPs or
sort data. No identity is sent. M2 will need a database (the library of card versions).

Prices and limits were checked on 30 Nov 2026 (sources below). They change, so check again
before signing up.

## Options

| | Railway alone | Vercel + Supabase Realtime | Vercel + Ably | Vercel + Liveblocks | Vercel + PartyServer (Cloudflare) |
|---|---|---|---|---|---|
| What runs the room | Our own relay (Node + `ws`), ~100 lines | Supabase presence/broadcast | Ably channels | Liveblocks rooms | Our own relay on a Durable Object |
| Free tier vs. our traffic | Free plan is $1 credit a month (too small for an always-on server). Hobby is **$5 a month including $5 of usage**. Messages aren't metered, only CPU, memory and egress. | **20 presence msgs/s** (100 broadcast/s), 2M msgs a month, deliveries counted per receiver. One dragging player goes over. | 500 msgs/s, 6M a month. Fine at first; a few busy sessions a day would use up the month. | 500 monthly active rooms; built for cursors. The free plan shows a Liveblocks watermark. | 100k requests a day, which include WebSocket messages. Likely fine, but the exact counting needs checking. |
| Who receives presence | Only our server | Supabase | Ably | Liveblocks | Our code, on Cloudflare |
| Logging (hard rule 3) | We write the relay, so it logs nothing. Railway's own proxy logs need checking. | Their policy | Their policy | Their policy | Our code; Cloudflare's request logs need checking |
| Maintenance | We own reconnects, room cleanup, one small server | Lowest | Low | Lowest for cursors | Medium |
| PR previews | Railway PR environments (needs setup) | Vercel, automatic | Vercel | Vercel | Vercel |
| M2 database | Railway Postgres, same place | Supabase Postgres, same service | Separate service | Separate service | D1 / Durable Object SQLite |
| Services to run | **1** | 2 | 2 | 2 | 2 |

The mixed option (static site on Vercel, relay only on Railway) has the costs of both and saves
nothing over Railway alone, so it's left out.

## Decision (proposed)
**Railway alone**, on the Hobby plan: one Railway service serves `public/` and runs our own
WebSocket relay in Node. Postgres on Railway comes later, for M2.

Why:
- **Privacy is ours to keep.** Presence only passes through code we wrote, which logs nothing and
  stores nothing. This is the strongest way to keep hard rule 3.
- **The traffic fits.** Railway bills resources, not messages, so 30 msgs/s per player costs
  nothing extra. The per-message free tiers either fail (Supabase) or would set the game's design.
- **One service, about $5 a month**, and the M2 database is in the same place.
- The relay is small: join a room, forward presence to the others, drop a player on disconnect.

## Consequences
- New dependencies (owner decision, accepted with this ADR): **Node** pinned in `mise.toml`, the
  `ws` package with an exact version, and a lockfile. `just dev` runs the relay and serves
  `public/` together.
- #3 becomes "Deploy to Railway". Vercel isn't used. The handoff's Vercel steps move to the
  history.
- **The protocol gets one change (M1):** send `cards` only when it changes, and `drag`/`cur`
  at up to 30 a second. This keeps messages small on any host. The exact message shape is an
  interface, so it goes to the owner in the M1 issue.
- Railway's proxy logs: confirm what they keep (IPs?) before the first public playtest. If
  needed, note it on the landing page.
- **Still open, for M1:** one shared board or room codes in the URL hash; nicknames or no names.
- If the relay ever becomes the hard part (many rooms, scaling), Liveblocks is the likely next
  step. `playConnect()` is the only seam, so switching stays contained.

## Sources (checked 30 Nov 2026)
- Railway pricing: https://docs.railway.com/pricing, https://railway.com/pricing.md
- Supabase Realtime limits: https://supabase.com/docs/guides/realtime/limits
- Ably free package: https://ably.com/docs/platform/pricing/free
- Liveblocks plans: https://liveblocks.io/docs/pricing/plans/free, https://liveblocks.io/pricing.md
- Cloudflare Durable Objects pricing: https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/durable-objects/durable-objects-pricing.mdx
- PartyServer: https://github.com/cloudflare/partykit/blob/main/packages/partyserver/README.md
