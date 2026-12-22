import { HttpError, clean } from "../lib/http.js";
import { randomCode } from "../lib/crypto.js";
import { dayKey, daysBetween, weekKey } from "../lib/time.js";
import { TIERS, tierFor, nextTierFor, activeEvent } from "./config.js";

const LEDGER_CAP = 30;
const REDEMPTION_CAP = 25;
const INDEX_KEY = "index:members";
const INDEX_STALE_MS = 10 * 60 * 1000;

export const BADGES = [
  { id: "first-steps", name: "First steps", desc: "Opened a MyCirkle account.", icon: "pin", test: () => true },
  { id: "streak-7", name: "Week streak", desc: "Checked in 7 days in a row.", icon: "flame", test: (m) => m.bestStreak >= 7 },
  { id: "streak-30", name: "Month streak", desc: "Checked in 30 days in a row.", icon: "flame", test: (m) => m.bestStreak >= 30 },
  { id: "streak-100", name: "Century streak", desc: "Checked in 100 days in a row.", icon: "crown", test: (m) => m.bestStreak >= 100 },
  { id: "roblox-linked", name: "Builder", desc: "Linked a Roblox account.", icon: "cube", test: (m) => !!m.robloxId },
  { id: "first-reward", name: "First reward", desc: "Redeemed your first reward.", icon: "gift", test: (m) => m.redemptions.length >= 1 },
  { id: "collector", name: "Collector", desc: "Redeemed five rewards.", icon: "gift", test: (m) => m.redemptions.length >= 5 },
  { id: "referrer", name: "Connector", desc: "A friend joined with your code.", icon: "link", test: (m) => m.referrals >= 1 },
  { id: "referrer-5", name: "Community builder", desc: "Five friends joined with your code.", icon: "users", test: (m) => m.referrals >= 5 },
  { id: "award-winner", name: "Award winner", desc: "Received a daily award.", icon: "award", test: (m) => (m.awardCount || 0) >= 1 },
  { id: "thousand", name: "One thousand", desc: "Earned 1,000 points in total.", icon: "star", test: (m) => m.lifetime >= 1000 },
  ...TIERS.slice(1).map((t) => ({ id: `tier-${t.id}`, name: `${t.name} member`, desc: `Reached the ${t.name} tier.`, icon: "trophy", test: (m) => m.lifetime >= t.min }))
];

/* ---------- storage ---------- */

export const memberKey = (id) => `user:${id}`;

export function normalise(raw) {
  if (!raw) return null;
  const m = { ...raw };
  m.schema = 2;
  m.points = Math.max(0, Math.trunc(Number(m.points) || 0));
  m.lifetime = Math.max(m.points, Math.trunc(Number(m.lifetime) || 0));
  m.weekKey ||= weekKey();
  m.weekPts = Math.trunc(Number(m.weekPts) || 0);
  m.streak = Math.trunc(Number(m.streak ?? m.loginStreak) || 0);
  m.bestStreak = Math.max(m.streak, Math.trunc(Number(m.bestStreak) || 0));
  m.lastCheckin = m.lastCheckin || m.lastLoginDate || null;
  m.freezes = Math.trunc(Number(m.freezes) || 0);
  m.displayName = clean(m.displayName || m.fullName || [m.firstName, m.lastName].filter(Boolean).join(" ") || m.discordUsername || "Member", 60);
  m.tz = m.tz || m.timezone || "Europe/London";
  m.lang = m.lang || m.language || "en-GB";
  m.prefs = { dm: true, tierDm: true, marketing: !!m.acceptedMarketing, ...(m.prefs || {}) };
  m.badges = Array.isArray(m.badges) ? m.badges : [];
  m.ledger = Array.isArray(m.ledger) ? m.ledger : [];
  m.redemptions = Array.isArray(m.redemptions) ? m.redemptions : [];
  m.referrals = Math.trunc(Number(m.referrals) || 0);
  m.status = m.status === "suspended" ? "suspended" : "active";
  m.tokenVersion = Math.trunc(Number(m.tokenVersion) || 0);
  m.awardDay = m.awardDay || null;
  m.awardsGot = Array.isArray(m.awardsGot) ? m.awardsGot : [];
  m.awardCount = Math.trunc(Number(m.awardCount) || 0);
  m.msgDay = m.msgDay || null;
  m.msgToday = Math.trunc(Number(m.msgToday) || 0);
  m.msgCarry = Math.trunc(Number(m.msgCarry) || 0);
  m.memberSince = m.memberSince || m.createdAt || m.registeredAt || m.joinedAt || m.accountCreated || new Date().toISOString();
  m.accountNumber = m.accountNumber || `MC-${randomCode(4)}-${randomCode(4)}`;
  return m;
}

export async function getMember(env, discordId) {
  if (!discordId || !/^\d{5,25}$/.test(String(discordId))) return null;
  const raw = await env.USERS_KV.get(memberKey(discordId), { type: "json" });
  if (!raw) return null;
  const legacy = raw.schema !== 2;
  const m = normalise(raw);
  if (legacy && !m.ledger.length) {
    // Bring the V1 activity feed across the first time a legacy account is opened.
    try {
      const acts = await env.USERS_KV.get(`activities:${discordId}`, { type: "json" });
      if (Array.isArray(acts)) m.ledger = acts.slice(0, LEDGER_CAP).map((a) => ({ t: a.timestamp, d: clean(a.description, 120) || "Activity", p: Number(a.points) || 0, k: a.type || "legacy" }));
    } catch { /* optional */ }
  }
  m._legacy = legacy;
  return m;
}

export async function saveMember(env, m, { index = true, force = false } = {}) {
  const { _legacy, ...clean_ } = m;
  await env.USERS_KV.put(memberKey(m.discordId), JSON.stringify(clean_));
  if (index) await touchIndex(env, m, force);
}

export async function findByCirkleId(env, cid) {
  if (!cid) return null;
  const id = await env.USERS_KV.get(`cid:${cid}`);
  return id ? getMember(env, id) : null;
}

/* ---------- member index (leaderboard, search and stats without scanning KV) ---------- */

function rowOf(m) {
  return [m.displayName, m.points, m.lifetime, m.weekPts, m.weekKey, m.status === "suspended" ? 1 : 0, m.cirkleId || "", Date.now(), m.discordUsername || "", m.robloxUsername || ""];
}

export async function readIndex(env) {
  const doc = await env.USERS_KV.get(INDEX_KEY, { type: "json" });
  return doc && doc.rows ? doc : { v: 1, rows: {} };
}

export async function touchIndex(env, m, force = false) {
  const doc = await readIndex(env);
  const old = doc.rows[m.discordId];
  const tierChanged = old && tierFor(old[2]).id !== tierFor(m.lifetime).id;
  if (!force && old && !tierChanged && Date.now() - old[7] < INDEX_STALE_MS) return;
  doc.rows[m.discordId] = rowOf(m);
  await env.USERS_KV.put(INDEX_KEY, JSON.stringify(doc));
}

export async function removeFromIndex(env, discordId) {
  const doc = await readIndex(env);
  if (doc.rows[discordId]) { delete doc.rows[discordId]; await env.USERS_KV.put(INDEX_KEY, JSON.stringify(doc)); }
}

/** Rebuild up to `limit` rows per call (KV subrequests are capped), returning a cursor to continue.
 *  Only keys shaped user:{discordId} are read, so V1 side keys such as redemption lists are skipped. */
export async function rebuildIndexPage(env, cursor, limit = 40) {
  const page = await env.USERS_KV.list({ prefix: "user:", cursor: cursor || undefined, limit });
  const doc = await readIndex(env);
  let changed = false;
  for (const k of page.keys) {
    const id = k.name.slice(5);
    if (!/^\d{5,25}$/.test(id)) continue;
    const m = await getMember(env, id);
    if (!m) continue;
    const row = rowOf(m);
    const old = doc.rows[id];
    // r[7] is a refresh stamp, so compare everything else to avoid pointless writes on the free plan
    if (!old || old.some((v, i) => i !== 7 && v !== row[i])) { doc.rows[id] = row; changed = true; }
  }
  if (changed) await env.USERS_KV.put(INDEX_KEY, JSON.stringify(doc));
  return { done: page.list_complete, cursor: page.list_complete ? null : page.cursor, count: Object.keys(doc.rows).length };
}

/** Called on a timer so the member list and the public statistics stay complete without anyone pressing a button. */
export async function scheduledReindex(env) {
  const cur = await env.USERS_KV.get("index:cursor");
  const out = await rebuildIndexPage(env, cur || "", 40);
  if (out.done) await env.USERS_KV.delete("index:cursor");
  else await env.USERS_KV.put("index:cursor", out.cursor);
  return out;
}

export function indexRows(doc) {
  const thisWeek = weekKey();
  return Object.entries(doc.rows).map(([id, r]) => ({
    id, name: r[0], points: r[1], lifetime: r[2], week: r[4] === thisWeek ? r[3] : 0, suspended: !!r[5], cirkleId: r[6], username: r[8], roblox: r[9], tier: tierFor(r[2]).id
  }));
}

/* ---------- points ---------- */

export function tierMultiplier(m, cfg) {
  const ev = cfg ? activeEvent(cfg) : null;
  return tierFor(m.lifetime).mult * (ev ? ev.mult : 1);
}

/**
 * The one place points change. Every award, check-in, adjustment and redemption goes through here,
 * so the ledger, lifetime total, weekly total, tier and badges can never drift apart.
 */
export function applyPoints(m, delta, { kind = "adjust", desc = "", by = null, multiply = false, cfg = null } = {}) {
  let amount = Math.trunc(delta);
  if (!amount) return { amount: 0, tierUp: null, badges: [] };
  const before = tierFor(m.lifetime);
  if (amount > 0 && multiply) amount = Math.max(1, Math.round(amount * tierMultiplier(m, cfg)));
  if (amount < 0 && m.points + amount < 0) throw new HttpError(400, `Not enough points. They have ${m.points}.`, { balance: m.points });

  const wk = weekKey();
  if (m.weekKey !== wk) { m.weekKey = wk; m.weekPts = 0; }
  m.points += amount;
  if (amount > 0) { m.lifetime += amount; m.weekPts += amount; }
  else if (kind === "adjust") m.lifetime = Math.max(m.points, m.lifetime + amount);

  m.ledger.unshift({ t: new Date().toISOString(), d: clean(desc, 120) || kind, p: amount, k: kind, ...(by ? { by: clean(by, 40) } : {}) });
  if (m.ledger.length > LEDGER_CAP) m.ledger.length = LEDGER_CAP;

  const after = tierFor(m.lifetime);
  const badges = grantBadges(m);
  return { amount, tierUp: after.id !== before.id && after.min > before.min ? after : null, badges };
}

export function grantBadges(m) {
  const fresh = [];
  for (const b of BADGES) if (!m.badges.includes(b.id) && b.test(m)) { m.badges.push(b.id); fresh.push(b); }
  return fresh;
}

/* ---------- check-in and streaks ---------- */

export function checkIn(m, cfg, today = dayKey()) {
  if (m.lastCheckin === today) return { already: true, streak: m.streak, points: m.points };
  const e = cfg.earn;
  let streak;
  let usedFreezes = 0;
  if (!m.lastCheckin) streak = 1;
  else {
    const gap = daysBetween(m.lastCheckin, today);
    const missed = Math.max(0, gap - 1);
    if (gap <= 0) streak = m.streak;
    else if (missed === 0) streak = m.streak + 1;
    else if (m.freezes >= missed) { usedFreezes = missed; streak = m.streak + 1; }
    else streak = 1;
  }
  m.freezes -= usedFreezes;
  m.streak = streak;
  m.bestStreak = Math.max(m.bestStreak, streak);
  m.lastCheckin = today;

  let bonus = 0;
  let note = "";
  if (streak % 30 === 0) { bonus = e.streak30Bonus; note = ` plus a ${streak}-day streak bonus`; }
  else if (streak % 7 === 0) { bonus = e.streak7Bonus; note = ` plus a ${streak}-day streak bonus`; }
  if (streak % 7 === 0) m.freezes = Math.min(2, m.freezes + 1);

  const res = applyPoints(m, e.checkinBase + bonus, { kind: "checkin", desc: `Daily check-in, day ${streak}${note}`, multiply: true, cfg });
  return { already: false, streak, earned: res.amount, bonus: bonus > 0, usedFreezes, freezes: m.freezes, tierUp: res.tierUp, badges: res.badges, points: m.points };
}

/* ---------- views ---------- */

export function publicMember(m, cfg) {
  const tier = tierFor(m.lifetime);
  const next = nextTierFor(m.lifetime);
  const today = dayKey();
  return {
    discordId: m.discordId,
    displayName: m.displayName,
    discordUsername: m.discordUsername,
    robloxUsername: m.robloxUsername || null,
    avatarUrl: m.avatarUrl || null,
    email: m.email || null,
    accountNumber: m.accountNumber,
    memberSince: m.memberSince,
    points: m.points,
    lifetime: m.lifetime,
    weekPoints: m.weekKey === weekKey() ? m.weekPts : 0,
    tier: { id: tier.id, name: tier.name, mult: tier.mult, perk: tier.perk },
    nextTier: next ? { id: next.id, name: next.name, min: next.min, remaining: next.min - m.lifetime } : null,
    tierProgress: next ? Math.min(1, (m.lifetime - tier.min) / (next.min - tier.min)) : 1,
    multiplier: Math.round(tierMultiplier(m, cfg) * 100) / 100,
    streak: m.lastCheckin && daysBetween(m.lastCheckin, today) > 1 + m.freezes ? 0 : m.streak,
    bestStreak: m.bestStreak,
    freezes: m.freezes,
    checkedInToday: m.lastCheckin === today,
    referralCode: m.referralCode,
    referrals: m.referrals,
    badges: m.badges.map((id) => BADGES.find((b) => b.id === id)).filter(Boolean).map(({ id, name, desc, icon }) => ({ id, name, desc, icon })),
    ledger: m.ledger,
    redemptions: m.redemptions,
    prefs: m.prefs,
    tz: m.tz,
    lang: m.lang,
    status: m.status,
    awardsToday: m.awardDay === today ? m.awardsGot : []
  };
}

export const staffView = (m, cfg) => ({ ...publicMember(m, cfg), cirkleId: m.cirkleId || null, robloxId: m.robloxId || null });

export function leaderboard(doc, period, me) {
  const rows = indexRows(doc).filter((r) => !r.suspended);
  const key = period === "week" ? "week" : "lifetime";
  rows.sort((a, b) => b[key] - a[key] || b.lifetime - a.lifetime);
  const top = rows.filter((r) => r[key] > 0).slice(0, 25).map((r, i) => ({ rank: i + 1, id: r.id, name: r.name, value: r[key], tier: r.tier, me: r.id === me }));
  const idx = rows.findIndex((r) => r.id === me);
  return { period: key === "week" ? "week" : "all", top, you: idx >= 0 ? { rank: idx + 1, value: rows[idx][key] } : null, total: rows.length };
}
