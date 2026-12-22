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

## Keeping existing MyCirkle accounts

V2 uses the same two KV namespaces as V1 (the ids in `wrangler.toml` are unchanged), so every existing account stays where it is. Old records are read as they are and upgraded the first time each member signs in or earns points. Nothing is deleted.

The member list and the public statistics are built from an index. Because V1 had no index, it has to be filled once:

1. Run `npx wrangler deploy`. The worker now has a cron trigger (every 10 minutes) that adds up to 40 members per run to the index, so the list completes by itself. Opening the manager dashboard and pressing "Rebuild member list" does the same thing faster.
2. Run `npm run backup` on a computer where you are signed in to Cloudflare (`npx wrangler login`). It saves every member record to `mycirkle-members-DATE.json`. The file holds personal data, so keep it private. It is ignored by git.
3. Managers can also download a lighter export (names, ids, points, tier) from `GET /api/manager/export`.

The landing page statistics (members, points earned) come only from the index. If the index is empty or the worker cannot be reached, the statistics strip is hidden rather than showing a guess.
