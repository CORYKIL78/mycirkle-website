# MyCirkle V2

A loyalty programme for the Cirkle community. Members sign in with CirkleID, earn points every day, climb five tiers and spend points on rewards.

- **Site**: static pages on GitHub Pages (`my.cirkledevelopment.co.uk`). Landing page, member dashboard at `/app/`, manager dashboard at `/manager/`.
- **API**: one Cloudflare Worker in `worker/` (free plan). It also receives Discord slash commands at `/interactions`.
- **Bot**: a small gateway process in `bot/` that watches activity and pays out message points. Only people with a MyCirkle account are tracked.

## Quick start

```
npm install
npm test            # unit tests, no network needed
npm run dev         # worker on localhost
npm run site        # static site on localhost:8080
```

## Docs

- [Setup and deployment](docs/SETUP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Discord commands](docs/COMMANDS.md)
- [Security notes](docs/SECURITY.md)

## Layout

```
index.html, signin/, callback/, app/, manager/   pages
assets/                                          css, js, logo
worker/src/                                      API, loyalty engine, Discord handler
bot/src/                                         gateway bot and command registration
tests/                                           node:test suites
```
