# Ember

A multiplayer, Civilization-style turn-based strategy game that runs entirely on
Cloudflare. Friends join the same session with a 6-character invite code and play
together in real time over WebSockets.

## How it works

- **Cloudflare Worker** serves the React client and routes `/api/*` + `/ws/*`.
- **One Durable Object per game** (`GameRoom`, addressed by `idFromName(inviteCode)`)
  holds the authoritative game state, hibernating WebSockets, and SQLite-backed
  persistence — idle games cost nothing and survive restarts.
- **Shared deterministic engine** (`src/shared/`): the server validates and applies
  each action, then broadcasts just the accepted action; every client replays it
  through the same engine, so all replicas stay identical. Sequence numbers detect
  gaps and trigger a full-state resync.
- **Client**: React UI panels + PixiJS (WebGL) hex map with pan/zoom, fog of war,
  and click-to-move/attack.

## Gameplay (v1)

Simultaneous turns — everyone acts, the turn advances when all players have ended it.
Found cities with settlers, work tiles, queue production (8 unit types, 5 buildings),
research a 15-tech tree, improve tiles with workers (farms/mines/roads), fight with
melee and ranged units, capture cities. Last civilization standing wins.

## Develop

```sh
npm install
npm run dev        # local dev server (client + worker + Durable Object)
npm test           # engine unit tests (vitest)
npm run check      # typecheck all three tsconfig projects
```

Open two browser tabs to play against yourself — each tab gets its own seat.

## Deploy

```sh
npx wrangler login # once
npm run deploy     # vite build + wrangler deploy
```

## Project layout

```
src/shared/   isomorphic game engine: hex math, mapgen, rules, protocol types
src/worker/   Worker entry + GameRoom Durable Object
src/client/   React app: lobby, PixiJS map canvas, UI panels, zustand store
```
