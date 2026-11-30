# values-sort

A free values card sort that several people play at once on one shared riso board. Coaches use it
with their clients, and anyone can use it on their own.

**Status:** M0: Foundation. The playtest prototype is in `public/`, and multiplayer is off until
the realtime service is chosen. Read `HANDOFF.md` first.

## Run it

```sh
just dev
```

Open http://localhost:8000. No build step: `public/` is served as is.

## Deploy on Vercel

1. In Vercel: Add New › Project › import `abettercoach/values-sort`.
2. Framework preset: **Other**. Build command: none. Output directory: `public`.
3. Deploy. Every push to `main` redeploys; every pull request gets a preview link.

Multiplayer needs a realtime service next to Vercel; see "The one seam to replace" in `HANDOFF.md`.

## Working on it

- Agents and humans: start with `AGENTS.md`.
- Setup on a new Mac: `docs/process/dev-setup.md`. GitHub token: `docs/process/github-setup.md`.
- Work is tracked in GitHub Issues and milestones.
