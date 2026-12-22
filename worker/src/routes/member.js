import { HttpError, json, readJson, clean } from "../lib/http.js";
import { dayKey } from "../lib/time.js";
import { TIERS, activeEvent, loadConfig } from "../loyalty/config.js";
import { getTodaysAwards } from "../loyalty/awards.js";
import { checkIn, publicMember, saveMember, readIndex, leaderboard, indexRows, BADGES } from "../loyalty/members.js";
import { createAccount, deleteAccount, notifyEarn, redeem } from "../loyalty/service.js";

const rewardView = (cfg, m) =>
  cfg.rewards.filter((r) => r.active).map((r) => {
    const need = TIERS.find((t) => t.id === r.minTier) || TIERS[0];
    return {
      id: r.id, name: r.name, desc: r.desc, cost: r.cost, icon: r.icon, minTier: need.id, minTierName: need.name,
      locked: m ? m.lifetime < need.min : false, soldOut: r.stock !== null && r.stock <= 0, stock: r.stock,
      owned: m ? m.redemptions.filter((x) => x.reward === r.id).length : 0, perUserLimit: r.perUserLimit
    };
  });

export async function me(ctx) {
  const { env, cfg, identity, account, manages, owner } = ctx;
  const today = await getTodaysAwards(env, cfg);
  const ev = activeEvent(cfg);
  return json({
    identity: { cirkleId: identity.cirkleId, name: identity.name, email: identity.email, avatarUrl: identity.avatarUrl, discordLinked: !!identity.discordId, discordUsername: identity.discordUsername, robloxUsername: identity.robloxUsername },
    hasAccount: !!account,
    account: account ? publicMember(account, cfg) : null,
    isManager: manages,
    isOwner: owner,
    today,
    tiers: TIERS,
    badgeCatalogue: BADGES.map(({ id, name, desc, icon }) => ({ id, name, desc, icon })),
    earn: cfg.earn,
    event: ev ? { name: ev.name, mult: ev.mult, end: ev.end } : null,
    announcement: cfg.announcement,
    maintenance: !!cfg.maintenance,
    rewards: rewardView(cfg, account),
    site: { programme: "MyCirkle", group: "Cirkle Development Group" }
  });
}

export async function create(ctx) {
  const body = await readJson(ctx.request);
  if (body.terms !== true) throw new HttpError(400, "Please accept the terms to continue.");
  if (ctx.account) throw new HttpError(409, "You already have a MyCirkle account.");
  if (ctx.cfg.maintenance && !ctx.manages) throw new HttpError(503, "MyCirkle is taking a short break. Please try again soon.");
  const m = await createAccount(ctx.env, ctx.cfg, ctx.identity, { referralCode: body.referralCode, prefs: body.prefs, tz: body.tz, displayName: body.displayName });
  return json({ account: publicMember(m, ctx.cfg) }, 201);
}

export async function update(ctx) {
  const body = await readJson(ctx.request);
  const m = ctx.account;
  if (body.displayName !== undefined) {
    const name = clean(body.displayName, 40);
    if (name.length < 2) throw new HttpError(400, "Your display name needs at least two characters.");
    m.displayName = name;
  }
  if (body.tz) m.tz = clean(body.tz, 60);
  if (body.prefs && typeof body.prefs === "object") {
    for (const k of ["dm", "tierDm", "marketing"]) if (typeof body.prefs[k] === "boolean") m.prefs[k] = body.prefs[k];
  }
  await saveMember(ctx.env, m, { force: body.displayName !== undefined });
  return json({ account: publicMember(m, ctx.cfg) });
}

export async function exportData(ctx) {
  const { _legacy, tokenVersion, ...data } = ctx.account;
  return json({ exportedAt: new Date().toISOString(), account: data });
}

export async function remove(ctx) {
  const body = await readJson(ctx.request);
  if (body.confirm !== "DELETE") throw new HttpError(400, "Type DELETE to confirm.");
  await deleteAccount(ctx.env, ctx.account);
  return json({ ok: true });
}

export async function checkin(ctx) {
  const m = ctx.account;
  if (m.status !== "active") throw new HttpError(403, "This account is suspended.");
  const r = checkIn(m, ctx.cfg, dayKey());
  if (r.already) return json({ already: true, streak: r.streak, points: r.points });
  await saveMember(ctx.env, m);
  ctx.waitUntil(notifyEarn(ctx.env, m, r, null, null));
  return json({ already: false, earned: r.earned, streak: r.streak, bonus: r.bonus, freezes: r.freezes, usedFreezes: r.usedFreezes, points: m.points, tierUp: r.tierUp?.name || null, badges: r.badges.map((b) => b.name), account: publicMember(m, ctx.cfg) });
}

export async function redeemReward(ctx) {
  const body = await readJson(ctx.request);
  const out = await redeem(ctx.env, ctx.cfg, ctx.account, clean(body.rewardId, 40));
  return json({ code: out.code, reward: out.reward.name, balance: out.balance, account: publicMember(ctx.account, ctx.cfg) });
}

export async function board(ctx, url) {
  const period = url.searchParams.get("period") === "week" ? "week" : "all";
  const doc = await readIndex(ctx.env);
  return json(leaderboard(doc, period, ctx.account?.discordId));
}

export async function publicStats(env) {
  const doc = await readIndex(env);
  const rows = indexRows(doc).filter((r) => !r.suspended);
  const tiers = Object.fromEntries(TIERS.map((t) => [t.id, 0]));
  let points = 0;
  for (const r of rows) { tiers[r.tier] += 1; points += r.lifetime; }
  const cfg = await loadConfig(env);
  return json({ members: rows.length, pointsEarned: points, tiers, awardsPerDay: cfg.awards.perDay }, 200, { "Cache-Control": "public, max-age=120" });
}
