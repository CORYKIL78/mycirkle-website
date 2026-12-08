# Setup

Some steps need a computer because they involve secrets or dashboards.

## 1. CirkleID client (computer)
In the CirkleID project's Vercel settings, add this entry to `OAUTH_CLIENTS` and redeploy:

```
{"client_id":"mycirkle","name":"MyCirkle","redirectUris":["https://my.cirkledevelopment.co.uk/callback/"],"shareLinkedAccounts":true}
```
The redirect URI must match exactly, including the trailing slash.

## 2. Worker secrets (computer)
```
npx wrangler secret put SESSION_SECRET     # long random string
npx wrangler secret put BOT_API_KEY        # long random string, shared with the bot
npx wrangler secret put DISCORD_PUBLIC_KEY
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put LOGS_WEBHOOK       # optional; also ACCOUNT_WEBHOOK, POINTS_WEBHOOK, REDEMPTION_WEBHOOK
npx wrangler secret put PARTNER_KEYS       # optional, JSON map of partner name to key
```
Set `OWNER_CIDS` in `wrangler.toml` (comma separated CirkleIDs), then `npm run deploy`.

## 3. Discord commands
```
BOT_TOKEN=... APPLICATION_ID=... npm run register   # optionally GUILD_ID for instant updates
```
The Interactions Endpoint URL in the Developer Portal stays `https://<worker>/interactions`.

## 4. Bot host (Render, free)
Environment: `BOT_TOKEN`, `BOT_API_KEY` (same as the worker), `WORKER_API_URL`. Start command: `npm run bot`.

## 5. First sign in
Sign in at `/manager/` with an owner CirkleID, then press **Rebuild member list** on the overview so older V1 members appear in search.

## 6. Clean up old secrets
The V1 repo exposed an admin password and Cloudflare admin secrets in its history. Rotate them anywhere they are still used.
