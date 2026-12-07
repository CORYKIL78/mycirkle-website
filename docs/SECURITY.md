# Security notes

- Prices and balances are only ever calculated on the server. The browser cannot set points.
- Discord requests are verified with Ed25519. The bot authenticates with a shared key.
- Sessions are signed, expire after 14 days and can be revoked.
- Manager routes check the CirkleID against the owner list and team list on every call.
- Staff actions are written to an audit log and the log webhook.
- Members can export or delete their data from the dashboard.
- Never commit secrets. `.env` and `.dev.vars` are ignored.
