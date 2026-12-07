import { HttpError } from "../lib/http.js";
import { signToken, verifyToken } from "../lib/crypto.js";
import { loadConfig } from "../loyalty/config.js";
import { getMember } from "../loyalty/members.js";

export const SESSION_DAYS = 14;

const list = (v) => (v || "").split(",").map((s) => s.trim()).filter(Boolean);

export const isOwner = (identity, env) => list(env.OWNER_CIDS).map((s) => s.toUpperCase()).includes(String(identity.cirkleId || "").toUpperCase());

export function isManager(identity, cfg, env) {
  if (isOwner(identity, env)) return true;
  const cid = String(identity.cirkleId || "").toUpperCase();
  return (cfg.managers || []).some((m) => String(m.cid).toUpperCase() === cid);
}

export async function issueSession(env, identity, tokenVersion = 0) {
  if (!env.SESSION_SECRET) throw new HttpError(500, "SESSION_SECRET is not set on the Worker.");
  return signToken({
    cid: identity.cirkleId, did: identity.discordId || null, name: identity.name, em: identity.email,
    av: identity.avatarUrl || null, dn: identity.discordUsername || null, rn: identity.robloxUsername || null, rid: identity.robloxId || null,
    tv: tokenVersion, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400
  }, env.SESSION_SECRET);
}

function identityFrom(p) {
  return { cirkleId: p.cid, discordId: p.did, name: p.name, email: p.em, avatarUrl: p.av, discordUsername: p.dn, robloxUsername: p.rn, robloxId: p.rid };
}

/**
 * Reads the bearer token and returns what the route needs.
 *  member: load the loyalty account too (and check it has not been signed out everywhere)
 *  manager: require a manager
 */
export async function authenticate(request, env, { member = false, manager = false } = {}) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const payload = await verifyToken(token, env.SESSION_SECRET);
  if (!payload) throw new HttpError(401, "Please sign in again.", { code: "signin" });
  const identity = identityFrom(payload);
  const cfg = await loadConfig(env);
  const manages = isManager(identity, cfg, env);

  let account = null;
  if (member || identity.discordId) {
    account = identity.discordId ? await getMember(env, identity.discordId) : null;
    if (account && account.tokenVersion !== (payload.tv || 0)) throw new HttpError(401, "You were signed out. Please sign in again.", { code: "signin" });
  }
  if (manager && !manages) throw new HttpError(403, "This area is for managers.");
  if (member) {
    if (!account) throw new HttpError(404, "You do not have a MyCirkle account yet.", { code: "no-account" });
    if (cfg.maintenance && !manages) throw new HttpError(503, "MyCirkle is taking a short break. Please try again soon.", { code: "maintenance" });
  }
  return { identity, cfg, account, manages, owner: isOwner(identity, env) };
}
