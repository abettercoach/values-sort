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

## Deploy

One Railway service serves the site and the shared room's WebSocket relay
(`docs/decisions/0003-hosting-and-realtime.md`). Every push to `main` deploys to
https://values-sort-production.up.railway.app. Every pull request gets its own preview
environment and link (Railway PR environments), deleted when the PR closes. A preview has its own
room, separate from production.

## Working on it

- Agents and humans: start with `AGENTS.md`.
- Setup on a new Mac: `docs/process/dev-setup.md`. GitHub token: `docs/process/github-setup.md`.
- Work is tracked in GitHub Issues and milestones.
