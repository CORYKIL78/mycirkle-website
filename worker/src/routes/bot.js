import { HttpError, json, readJson, clean, int } from "../lib/http.js";
import { timingSafeEqual } from "../lib/crypto.js";
import { dayKey } from "../lib/time.js";
import { activeEvent, loadConfig } from "../loyalty/config.js";
import { applyPoints, getMember, readIndex, saveMember, findByCirkleId } from "../loyalty/members.js";
import { notifyEarn } from "../loyalty/service.js";

function requireKey(request, secret) {
  const given = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!secret || !given || !timingSafeEqual(given, secret)) throw new HttpError(401, "Invalid key.");
}

/** The bot downloads who is a member and how it should behave. Nobody else is ever tracked. */
export async function sync(request, env) {
  requireKey(request, env.BOT_API_KEY);
  const cfg = await loadConfig(env);
  const doc = await readIndex(env);
  const ev = activeEvent(cfg);
  return json({
    members: Object.entries(doc.rows).filter(([, r]) => !r[5]).map(([id]) => id),
    bot: cfg.bot,
    earn: { threshold: cfg.earn.msgThreshold, points: cfg.earn.msgPoints, dailyCap: cfg.earn.msgDailyCap },
    event: ev ? { name: ev.name, mult: ev.mult } : null,
    maintenance: !!cfg.maintenance
  });
}

const MAX_MEMBERS_PER_CALL = 20; // keeps each call inside the Worker free-plan subrequest limit

export async function activity(request, env, ctx) {
  requireKey(request, env.BOT_API_KEY);
  const body = await readJson(request, 20_000);
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, MAX_MEMBERS_PER_CALL);
  const cfg = await loadConfig(env);
  const { msgThreshold, msgPoints, msgDailyCap } = cfg.earn;
  const today = dayKey();
  const awarded = {};
  for (const it of items) {
    const id = clean(it?.discordId, 25);
    const messages = int(it?.messages, 0, 300, 0);
    if (!id || !messages) continue;
    const m = await getMember(env, id);
    if (!m || m.status !== "active") continue; // not a MyCirkle member: ignored, nothing stored
    if (m.msgDay !== today) { m.msgDay = today; m.msgToday = 0; m.msgCarry = 0; }
    m.msgCarry += messages;
    const units = Math.floor(m.msgCarry / msgThreshold);
    if (!units) { await saveMember(env, m, { index: false }); continue; }
    m.msgCarry -= units * msgThreshold;
    const base = Math.min(units * msgPoints, Math.max(0, msgDailyCap - m.msgToday));
    if (base <= 0) { m.msgCarry = 0; await saveMember(env, m, { index: false }); continue; }
    m.msgToday += base;
    const res = applyPoints(m, base, { kind: "activity", desc: "Active in the community", multiply: true, cfg });
    await saveMember(env, m);
    awarded[id] = res.amount;
    if (res.tierUp) ctx.waitUntil(notifyEarn(env, m, res, null, null));
  }
  return json({ awarded });
}

/** Other Cirkle apps can award points to their own users, using a key per app. */
export async function partnerAward(request, env) {
  let keys = {};
  try { keys = JSON.parse(env.PARTNER_KEYS || "{}"); } catch { keys = {}; }
  const given = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const partner = Object.entries(keys).find(([, k]) => given && timingSafeEqual(given, String(k)))?.[0];
  if (!partner) throw new HttpError(401, "Invalid partner key.");

  const body = await readJson(request);
  const ref = clean(body.ref, 80);
  if (!ref) throw new HttpError(400, "Send a unique `ref` so a retry never pays twice.");
  const points = int(body.points, 1, 100, 0);
  if (!points) throw new HttpError(400, "points must be between 1 and 100.");
  const m = body.discordId ? await getMember(env, clean(body.discordId, 25)) : await findByCirkleId(env, clean(body.cirkleId, 20).toUpperCase());
  if (!m) return json({ awarded: 0, reason: "not-a-member" });
  if (m.status !== "active") return json({ awarded: 0, reason: "suspended" });

  const dedupe = `pref:${partner}:${ref}`;
  if (await env.USERS_KV.get(dedupe)) return json({ awarded: 0, reason: "duplicate" });
  const cfg = await loadConfig(env);
  const res = applyPoints(m, points, { kind: "partner", desc: clean(body.reason, 100) || `Reward from ${partner}`, by: partner, multiply: true, cfg });
  await saveMember(env, m);
  await env.USERS_KV.put(dedupe, "1", { expirationTtl: 60 * 60 * 24 * 7 });
  return json({ awarded: res.amount, balance: m.points });
}
