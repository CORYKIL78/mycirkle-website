# Architecture

**Sign in.** The site starts a CirkleID OAuth flow with PKCE. The Worker exchanges the code, then issues a stateless HMAC signed session token (14 days). Each token carries a version number, so "sign out everywhere" and suspensions work by bumping the member's version.

**Data (Workers KV).**
- `user:{discordId}` member record. Older V1 records are read as they are and upgraded on first sign in.
- `cid:`, `code:`, `rcode:` lookup keys for CirkleID, referral codes and redemption codes.
- `index:members` compact list used for search and leaderboards, so these never scan KV (free plan allows 50 subrequests per request).
- `cfg` earning rules, rewards, awards pool, events, announcement, bot settings, managers. Also `awards:state`, `pending:redemptions`, `audit`.

**Loyalty rules.** Tiers use lifetime points. Check-in base points, 7 and 30 day bonuses, streak freezes (up to two), referral and welcome bonuses, and message earning with a daily cap, all editable in the manager dashboard. Every points change goes through one function so ledgers stay consistent.

**Daily awards.** A seeded shuffle picks the day's awards from the pool. It never repeats the previous day's set. Managers can reroll, add custom awards and switch any off.

**Bot.** Gateway intents are guilds and guild messages only, no message content. It batches counts per member and sends at most 20 members per call. People without an account are ignored without any writes.

**Partner API.** `POST /api/partner/award` with a partner key and a unique `ref` pays points once per `ref`.
