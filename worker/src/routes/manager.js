import { HttpError, json, readJson, clean, int } from "../lib/http.js";
import { COLOURS, log } from "../lib/discord.js";
import { TIERS, activeEvent, awardPool, saveConfig, sanitiseAward, sanitiseReward, DEFAULT_AWARDS } from "../loyalty/config.js";
import { getTodaysAwards } from "../loyalty/awards.js";
import { getMember, indexRows, readIndex, rebuildIndexPage, saveMember, staffView } from "../loyalty/members.js";
import { fulfil, grantAward, pendingRedemptions, staffAdjust, deleteAccount } from "../loyalty/service.js";

async function audit(env, ctx, action, detail = "") {
  const list = (await env.BOT_CONFIG_KV?.get("audit", { type: "json" })) || [];
  list.unshift({ t: new Date().toISOString(), by: ctx.identity.name || ctx.identity.cirkleId, action, detail: clean(detail, 160) });
  await env.BOT_CONFIG_KV.put("audit", JSON.stringify(list.slice(0, 80)));
  await log(env, "staff", { title: action, description: clean(detail, 300) || undefined, color: COLOURS.brand, fields: [{ name: "By", value: ctx.identity.name || ctx.identity.cirkleId, inline: true }] });
}

const persist = async (ctx) => saveConfig(ctx.env, ctx.cfg);
const actor = (ctx) => ctx.identity.name || "Manager";

export async function overview(ctx) {
  const { env, cfg } = ctx;
  const [today, doc, pending, auditList] = await Promise.all([
    getTodaysAwards(env, cfg),
    readIndex(env),
    pendingRedemptions(env),
    env.BOT_CONFIG_KV.get("audit", { type: "json" })
  ]);
  const rows = indexRows(doc);
  const tiers = Object.fromEntries(TIERS.map((t) => [t.id, 0]));
  let circulating = 0, lifetime = 0, weekly = 0, suspended = 0;
  for (const r of rows) { tiers[r.tier] += 1; circulating += r.points; lifetime += r.lifetime; weekly += r.week; if (r.suspended) suspended += 1; }
  const ev = activeEvent(cfg);
  return json({
    stats: { members: rows.length, circulating, lifetime, weekly, suspended, tiers, pending: pending.list.length, redeemed: pending.redeemed || 0 },
    today,
    top: rows.filter((r) => !r.suspended).sort((a, b) => b.lifetime - a.lifetime).slice(0, 6).map((r) => ({ id: r.id, name: r.name, lifetime: r.lifetime, tier: r.tier })),
    pending: pending.list.slice(0, 8),
    audit: (auditList || []).slice(0, 10),
    event: ev,
    announcement: cfg.announcement,
    maintenance: !!cfg.maintenance,
    perDay: cfg.awards.perDay,
    poolSize: awardPool(cfg).length
  });
}

export async function members(ctx, url) {
  const q = clean(url.searchParams.get("q"), 60).toLowerCase();
  const sort = url.searchParams.get("sort") || "lifetime";
  const rows = indexRows(await readIndex(ctx.env))
    .filter((r) => !q || r.name.toLowerCase().includes(q) || (r.username || "").toLowerCase().includes(q) || r.id.includes(q) || (r.cirkleId || "").toLowerCase().includes(q) || (r.roblox || "").toLowerCase().includes(q))
    .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : b[sort === "points" ? "points" : "lifetime"] - a[sort === "points" ? "points" : "lifetime"]));
  return json({ total: rows.length, members: rows.slice(0, 60) });
}

/** A plain backup of every indexed member (no tokens or secrets), for managers to download. */
export async function exportMembers(ctx) {
  const rows = indexRows(await readIndex(ctx.env)).map(({ id, name, username, cirkleId, roblox, points, lifetime, tier, suspended }) => ({ discordId: id, name, discordUsername: username || "", cirkleId: cirkleId || "", roblox: roblox || "", points, lifetime, tier, suspended }));
  await audit(ctx.env, ctx, "Member list exported", `${rows.length} members`);
  return json({ exportedAt: new Date().toISOString(), count: rows.length, members: rows });
}

export async function reindex(ctx, url) {
  const out = await rebuildIndexPage(ctx.env, url.searchParams.get("cursor") || "");
  if (out.done) await audit(ctx.env, ctx, "Member index rebuilt", `${out.count} members`);
  return json(out);
}

export async function member(ctx, id) {
  const m = await getMember(ctx.env, id);
  if (!m) throw new HttpError(404, "No member with that ID.");
  return json({ member: staffView(m, ctx.cfg) });
}

export async function adjustPoints(ctx, id) {
  const body = await readJson(ctx.request);
  const delta = int(body.delta, -100000, 100000, 0);
  if (!delta) throw new HttpError(400, "Enter a number of points above or below zero.");
  const m = await getMember(ctx.env, id);
  if (!m) throw new HttpError(404, "No member with that ID.");
  await staffAdjust(ctx.env, ctx.cfg, m, delta, clean(body.reason, 120), actor(ctx));
  return json({ member: staffView(m, ctx.cfg) });
}

export async function setStatus(ctx, id) {
  const body = await readJson(ctx.request);
  const m = await getMember(ctx.env, id);
  if (!m) throw new HttpError(404, "No member with that ID.");
  m.status = body.status === "suspended" ? "suspended" : "active";
  m.tokenVersion += m.status === "suspended" ? 1 : 0;
  await saveMember(ctx.env, m, { force: true });
  await audit(ctx.env, ctx, m.status === "suspended" ? "Member suspended" : "Member reinstated", `${m.displayName} (${m.discordId}). ${clean(body.reason, 100)}`);
  return json({ member: staffView(m, ctx.cfg) });
}

export async function removeMember(ctx, id) {
  const m = await getMember(ctx.env, id);
  if (!m) throw new HttpError(404, "No member with that ID.");
  await deleteAccount(ctx.env, m, `Removed by ${actor(ctx)}`);
  await audit(ctx.env, ctx, "Member removed", `${m.displayName} (${m.discordId})`);
  return json({ ok: true });
}

export async function giveAward(ctx) {
  const body = await readJson(ctx.request);
  const m = await getMember(ctx.env, clean(body.discordId, 25));
  if (!m) throw new HttpError(404, "That person is not a MyCirkle member.");
  const r = await grantAward(ctx.env, ctx.cfg, m, clean(body.awardId, 40), actor(ctx));
  return json({ ok: true, award: r.award.name, earned: r.amount, member: staffView(m, ctx.cfg) });
}

export async function rerollAwards(ctx) {
  const today = await getTodaysAwards(ctx.env, ctx.cfg, { reroll: true });
  await audit(ctx.env, ctx, "Daily awards rerolled", today.awards.map((a) => a.name).join(", "));
  return json({ today });
}

export async function awardPoolGet(ctx) {
  const off = new Set(ctx.cfg.awards.disabled || []);
  return json({ perDay: ctx.cfg.awards.perDay, awards: [...DEFAULT_AWARDS.map((a) => ({ ...a, builtin: true })), ...(ctx.cfg.awards.custom || [])].map((a) => ({ ...a, enabled: !off.has(a.id) })) });
}

export async function awardPoolEdit(ctx) {
  const body = await readJson(ctx.request);
  const a = ctx.cfg.awards;
  if (body.action === "perDay") a.perDay = int(body.perDay, 1, 6, 3);
  else if (body.action === "toggle") {
    const id = clean(body.id, 40);
    const set = new Set(a.disabled || []);
    set.has(id) ? set.delete(id) : set.add(id);
    if (awardPool({ awards: { ...a, disabled: [...set] } }).length < a.perDay * 2) throw new HttpError(400, "Keep at least twice as many awards enabled as you feature each day, so they can rotate.");
    a.disabled = [...set];
  } else if (body.action === "upsert") {
    const next = sanitiseAward(body.award);
    if (DEFAULT_AWARDS.some((d) => d.id === next.id)) throw new HttpError(409, "That ID belongs to a built-in award. Choose a different name.");
    a.custom = [...(a.custom || []).filter((x) => x.id !== next.id), next].slice(0, 40);
  } else if (body.action === "delete") {
    a.custom = (a.custom || []).filter((x) => x.id !== clean(body.id, 40));
  } else throw new HttpError(400, "Unknown action.");
  await persist(ctx);
  await audit(ctx.env, ctx, "Award pool changed", body.action);
  return awardPoolGet(ctx);
}

export async function rewardsGet(ctx) { return json({ rewards: ctx.cfg.rewards }); }

export async function rewardsEdit(ctx) {
  const body = await readJson(ctx.request);
  if (body.action === "upsert") {
    const next = sanitiseReward(body.reward);
    ctx.cfg.rewards = [...ctx.cfg.rewards.filter((r) => r.id !== next.id), next].sort((a, b) => a.cost - b.cost);
  } else if (body.action === "delete") {
    if (ctx.cfg.rewards.length <= 1) throw new HttpError(400, "Keep at least one reward.");
    ctx.cfg.rewards = ctx.cfg.rewards.filter((r) => r.id !== clean(body.id, 40));
  } else throw new HttpError(400, "Unknown action.");
  await persist(ctx);
  await audit(ctx.env, ctx, "Rewards changed", body.reward?.name || body.id || "");
  return json({ rewards: ctx.cfg.rewards });
}

export async function redemptions(ctx) { return json(await pendingRedemptions(ctx.env)); }

export async function fulfilReward(ctx) {
  const body = await readJson(ctx.request);
  const out = await fulfil(ctx.env, clean(body.code, 20).toUpperCase(), actor(ctx), body.note);
  return json({ ok: true, reward: out.redemption.name, member: out.member.displayName });
}

export async function setEvent(ctx) {
  const body = await readJson(ctx.request);
  if (body.action === "stop") { ctx.cfg.event = null; await persist(ctx); await audit(ctx.env, ctx, "Bonus event ended"); return json({ event: null }); }
  const mult = Math.min(5, Math.max(1.1, Number(body.mult) || 2));
  const hours = int(body.hours, 1, 24 * 30, 24);
  const now = Date.now();
  ctx.cfg.event = { name: clean(body.name, 40) || "Bonus points", mult: Math.round(mult * 100) / 100, start: new Date(now).toISOString(), end: new Date(now + hours * 3600_000).toISOString() };
  await persist(ctx);
  await audit(ctx.env, ctx, "Bonus event started", `${ctx.cfg.event.name} x${ctx.cfg.event.mult} for ${hours}h`);
  return json({ event: ctx.cfg.event });
}

export async function setAnnouncement(ctx) {
  const body = await readJson(ctx.request);
  const text = clean(body.text, 220);
  ctx.cfg.announcement = text ? { text, tone: ["info", "warn", "ok"].includes(body.tone) ? body.tone : "info", at: new Date().toISOString() } : null;
  await persist(ctx);
  await audit(ctx.env, ctx, text ? "Announcement posted" : "Announcement cleared", text);
  return json({ announcement: ctx.cfg.announcement });
}

export async function setMaintenance(ctx) {
  const body = await readJson(ctx.request);
  ctx.cfg.maintenance = !!body.on;
  await persist(ctx);
  await audit(ctx.env, ctx, ctx.cfg.maintenance ? "Maintenance mode on" : "Maintenance mode off");
  return json({ maintenance: ctx.cfg.maintenance });
}

export async function earnRules(ctx) {
  const body = await readJson(ctx.request);
  const e = ctx.cfg.earn;
  const set = (k, min, max) => { if (body[k] !== undefined) e[k] = int(body[k], min, max, e[k]); };
  set("checkinBase", 0, 100); set("streak7Bonus", 0, 1000); set("streak30Bonus", 0, 5000); set("welcomeBonus", 0, 1000);
  set("robloxLinkBonus", 0, 500); set("referralBonus", 0, 1000); set("msgThreshold", 1, 100); set("msgPoints", 0, 100); set("msgDailyCap", 0, 500);
  await persist(ctx);
  await audit(ctx.env, ctx, "Earning rules changed");
  return json({ earn: e });
}

export async function botGet(ctx) { return json({ bot: ctx.cfg.bot }); }

export async function botEdit(ctx) {
  const body = await readJson(ctx.request);
  const b = ctx.cfg.bot;
  if (typeof body.power === "boolean") b.power = body.power;
  if (body.status !== undefined) b.status = clean(body.status, 60) || b.status;
  if (body.activityType !== undefined) b.activityType = [0, 2, 3, 5].includes(Number(body.activityType)) ? Number(body.activityType) : 3;
  if (typeof body.rotation === "boolean") b.rotation = body.rotation;
  if (body.rotateSeconds !== undefined) b.rotateSeconds = int(body.rotateSeconds, 20, 3600, 60);
  if (Array.isArray(body.statusList)) b.statusList = body.statusList.map((s) => clean(s, 60)).filter(Boolean).slice(0, 10);
  if (Array.isArray(body.messageChannels)) b.messageChannels = body.messageChannels.map((s) => clean(s, 25)).filter((s) => /^\d{5,25}$/.test(s)).slice(0, 25);
  await persist(ctx);
  await audit(ctx.env, ctx, "Bot settings changed");
  return json({ bot: b });
}

export async function managersGet(ctx) { return json({ managers: ctx.cfg.managers, owner: ctx.owner }); }

export async function managersEdit(ctx) {
  if (!ctx.owner) throw new HttpError(403, "Only owners can change who manages MyCirkle.");
  const body = await readJson(ctx.request);
  const cid = clean(body.cid, 20).toUpperCase();
  if (!/^CID-[A-Z0-9]{4,12}$/.test(cid)) throw new HttpError(400, "Enter a CirkleID such as CID-ABC123.");
  if (body.action === "remove") ctx.cfg.managers = ctx.cfg.managers.filter((m) => String(m.cid).toUpperCase() !== cid);
  else if (!ctx.cfg.managers.some((m) => String(m.cid).toUpperCase() === cid)) ctx.cfg.managers.push({ cid, label: clean(body.label, 40), addedBy: actor(ctx), at: new Date().toISOString() });
  await persist(ctx);
  await audit(ctx.env, ctx, body.action === "remove" ? "Manager removed" : "Manager added", cid);
  return json({ managers: ctx.cfg.managers });
}

export async function auditList(ctx) { return json({ audit: (await ctx.env.BOT_CONFIG_KV.get("audit", { type: "json" })) || [] }); }
