import { HttpError, json, readJson, clean, rateLimit } from "../lib/http.js";
import { loadConfig } from "../loyalty/config.js";
import { getMember, saveMember, normalise } from "../loyalty/members.js";
import { issueSession, isManager, isOwner } from "./session.js";

function redirectAllowed(uri, env) {
  try {
    const u = new URL(uri);
    if (u.pathname !== "/callback/") return false;
    const site = new URL(env.SITE_URL || "https://my.cirkledevelopment.co.uk");
    if (u.origin === site.origin) return true;
    return (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).includes(u.origin) || /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  } catch { return false; }
}

export async function callback(request, env, ip) {
  if (!rateLimit(`cb:${ip}`, 20, 60_000)) throw new HttpError(429, "Too many sign-in attempts. Wait a minute and try again.");
  const body = await readJson(request);
  const code = clean(body.code, 300);
  const verifier = clean(body.code_verifier, 200);
  const redirectUri = clean(body.redirect_uri, 300);
  if (!code || !verifier) throw new HttpError(400, "The sign-in response was incomplete.");
  if (!redirectAllowed(redirectUri, env)) throw new HttpError(400, "That return address is not allowed.");

  const base = (env.CIRKLEID_URL || "https://id.teamcirkle.co.uk").replace(/\/$/, "");
  let res;
  try {
    res = await fetch(`${base}/api/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, code_verifier: verifier, client_id: env.CIRKLEID_CLIENT_ID || "mycirkle", redirect_uri: redirectUri })
    });
  } catch {
    throw new HttpError(502, "CirkleID could not be reached. Please try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.user) throw new HttpError(401, data.error || "CirkleID did not accept that sign-in. Please try again.");

  const u = data.user;
  const identity = {
    cirkleId: u.id, name: clean(u.name, 80), email: clean(u.email, 120), avatarUrl: u.avatarUrl || null,
    discordId: u.discord?.id ? String(u.discord.id) : null, discordUsername: clean(u.discord?.username, 60) || null,
    robloxId: u.roblox?.id ? String(u.roblox.id) : null, robloxUsername: clean(u.roblox?.username, 60) || null
  };

  // Best effort: we only needed the code exchange, so retire the CirkleID bearer straight away.
  if (data.access_token) fetch(`${base}/api/oauth/revoke`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.access_token}` }, body: JSON.stringify({ token: data.access_token }) }).catch(() => {});

  let tv = 0;
  let hasAccount = false;
  if (identity.discordId) {
    const m = await getMember(env, identity.discordId);
    if (m) {
      hasAccount = true;
      tv = m.tokenVersion;
      const before = JSON.stringify([m.cirkleId, m.email, m.avatarUrl, m.robloxUsername, m.robloxId, m.discordUsername]);
      m.cirkleId = identity.cirkleId;
      m.email = identity.email || m.email;
      m.avatarUrl = identity.avatarUrl || m.avatarUrl;
      m.robloxUsername = identity.robloxUsername || m.robloxUsername;
      m.robloxId = identity.robloxId || m.robloxId;
      m.discordUsername = identity.discordUsername || m.discordUsername;
      const needsSave = before !== JSON.stringify([m.cirkleId, m.email, m.avatarUrl, m.robloxUsername, m.robloxId, m.discordUsername]) || m._legacy;
      if (needsSave) {
        if (m.cirkleId) await env.USERS_KV.put(`cid:${m.cirkleId}`, m.discordId);
        if (m.referralCode) await env.USERS_KV.put(`code:${m.referralCode}`, m.discordId);
        await saveMember(env, m, { force: true });
      }
    }
  }
  const token = await issueSession(env, identity, tv);
  const cfg = await loadConfig(env);
  return json({ token, hasAccount, isManager: isManager(identity, cfg, env), isOwner: isOwner(identity, env), identity: { name: identity.name, discordLinked: !!identity.discordId } });
}

export async function signOutEverywhere(ctx) {
  const m = ctx.account;
  if (!m) return json({ ok: true });
  m.tokenVersion += 1;
  await saveMember(ctx.env, m, { index: false });
  return json({ ok: true });
}
