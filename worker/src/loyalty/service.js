import { HttpError, clean } from "../lib/http.js";
import { randomCode } from "../lib/crypto.js";
import { dayKey } from "../lib/time.js";
import { COLOURS, dm, log, mention, fmt } from "../lib/discord.js";
import { TIERS, tierFor, activeEvent } from "./config.js";
import { applyPoints, getMember, saveMember, memberKey, removeFromIndex, touchIndex, publicMember, normalise, grantBadges } from "./members.js";
import { getTodaysAwards } from "./awards.js";

const SITE = (env) => (env.SITE_URL || "https://my.cirkledevelopment.co.uk").replace(/\/$/, "");

/* ---------- notifications ---------- */

export async function notifyEarn(env, m, res, title, body) {
  if (res.tierUp && m.prefs.tierDm) {
    await dm(env, m.discordId, {
      embeds: [{ title: `You reached ${res.tierUp.name}`, description: `Your lifetime points have taken you to **${res.tierUp.name}**. ${res.tierUp.perk}`, color: COLOURS.gold, url: `${SITE(env)}/app/`, footer: { text: "MyCirkle" } }]
    });
  } else if (title && m.prefs.dm) {
    await dm(env, m.discordId, { embeds: [{ title, description: body, color: COLOURS.brand, footer: { text: "MyCirkle" } }] });
  }
}

/* ---------- account lifecycle ---------- */

export async function createAccount(env, cfg, identity, { referralCode, prefs, tz, displayName } = {}) {
  const discordId = identity.discordId;
  if (!discordId) throw new HttpError(400, "Link your Discord account in CirkleID first, then try again.");
  if (await env.USERS_KV.get(memberKey(discordId))) throw new HttpError(409, "You already have a MyCirkle account.");

  const code = await freeReferralCode(env, identity.name || identity.discordUsername || "MEMBER");
  const m = {
    schema: 2,
    discordId,
    discordUsername: identity.discordUsername || "",
    cirkleId: identity.cirkleId,
    email: identity.email || "",
    displayName: clean(displayName || identity.name || identity.discordUsername || "Member", 60),
    robloxUsername: identity.robloxUsername || "",
    robloxId: identity.robloxId || "",
    avatarUrl: identity.avatarUrl || "",
    memberSince: new Date().toISOString(),
    points: 0, lifetime: 0, referralCode: code,
    tz: clean(tz || "Europe/London", 60),
    prefs: { dm: prefs?.dm !== false, tierDm: prefs?.tierDm !== false, marketing: !!prefs?.marketing },
    termsAt: new Date().toISOString()
  };
  const member = normalise(m);

  applyPoints(member, cfg.earn.welcomeBonus, { kind: "welcome", desc: "Welcome to MyCirkle" });
  if (member.robloxId) applyPoints(member, cfg.earn.robloxLinkBonus, { kind: "quest", desc: "Linked your Roblox account" });

  let referrer = null;
  const refCode = clean(referralCode, 24).toUpperCase();
  if (refCode) {
    const refId = await env.USERS_KV.get(`code:${refCode}`);
    referrer = refId && refId !== discordId ? await getMember(env, refId) : null;
    if (referrer && referrer.status === "active") {
      member.referredBy = referrer.discordId;
      applyPoints(member, cfg.earn.referralBonus, { kind: "referral", desc: "Joined with a friend's code" });
    } else referrer = null;
  }
  grantBadges(member);

  await saveMember(env, member, { force: true });
  await env.USERS_KV.put(`cid:${identity.cirkleId}`, discordId);
  await env.USERS_KV.put(`code:${code}`, discordId);

  if (referrer) {
    referrer.referrals += 1;
    const res = applyPoints(referrer, cfg.earn.referralBonus, { kind: "referral", desc: `${member.displayName} joined with your code` });
    await saveMember(env, referrer);
    await notifyEarn(env, referrer, res, "A friend joined", `**${member.displayName}** joined MyCirkle with your code. You earned **${cfg.earn.referralBonus}** points.`);
  }

  await log(env, "accounts", { title: "New member", description: `${mention(discordId)} opened a MyCirkle account.`, color: COLOURS.ok, fields: [{ name: "Name", value: member.displayName, inline: true }, { name: "Referred", value: referrer ? "Yes" : "No", inline: true }] });
  await dm(env, discordId, {
    embeds: [{ title: "Welcome to MyCirkle", description: `Your account is ready, with **${fmt(member.points)}** points to start. Check in daily to build a streak, and keep an eye on the daily awards.`, color: COLOURS.brand, url: `${SITE(env)}/app/`, footer: { text: "MyCirkle" } }]
  });
  return member;
}

async function freeReferralCode(env, name) {
  const base = clean(name, 20).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "CIRKLE";
  for (let i = 0; i < 5; i++) {
    const code = `${base}-${randomCode(4)}`;
    if (!(await env.USERS_KV.get(`code:${code}`))) return code;
  }
  return `${base}-${randomCode(6)}`;
}

export async function deleteAccount(env, m, reason = "Member request") {
  await env.USERS_KV.delete(memberKey(m.discordId));
  if (m.cirkleId) await env.USERS_KV.delete(`cid:${m.cirkleId}`);
  if (m.referralCode) await env.USERS_KV.delete(`code:${m.referralCode}`);
  await env.USERS_KV.delete(`activities:${m.discordId}`);
  await removeFromIndex(env, m.discordId);
  await log(env, "accounts", { title: "Account deleted", description: `${mention(m.discordId)} (${m.displayName}) was removed.`, color: COLOURS.danger, fields: [{ name: "Reason", value: reason }] });
}

/* ---------- awards ---------- */

export async function grantAward(env, cfg, member, awardId, by) {
  const today = dayKey();
  const { awards } = await getTodaysAwards(env, cfg);
  const award = awards.find((a) => a.id === awardId);
  if (!award) throw new HttpError(400, "That award is not featured today.");
  if (member.status !== "active") throw new HttpError(403, "That account is suspended.");
  if (member.awardDay !== today) { member.awardDay = today; member.awardsGot = []; }
  if (member.awardsGot.includes(award.id)) throw new HttpError(409, `They already received ${award.name} today.`);
  member.awardsGot.push(award.id);
  member.awardCount += 1;
  const res = applyPoints(member, award.points, { kind: "award", desc: `Daily award: ${award.name}`, by, multiply: true, cfg });
  await saveMember(env, member);
  await log(env, "points", { title: "Daily award", description: `${mention(member.discordId)} received **${award.name}**.`, color: COLOURS.gold, fields: [{ name: "Points", value: `+${fmt(res.amount)}`, inline: true }, { name: "By", value: by || "Staff", inline: true }] });
  await notifyEarn(env, member, res, `Daily award: ${award.name}`, `${award.desc}\n\nYou earned **${fmt(res.amount)}** points. Balance: **${fmt(member.points)}**.`);
  return { award, ...res };
}

/* ---------- rewards ---------- */

const REDEEM_INDEX = "pending:redemptions";

async function readPending(env) {
  return (await env.BOT_CONFIG_KV?.get(REDEEM_INDEX, { type: "json" })) || { list: [], redeemed: 0 };
}

export const pendingRedemptions = readPending;

export async function redeem(env, cfg, m, rewardId) {
  const reward = cfg.rewards.find((r) => r.id === rewardId && r.active);
  if (!reward) throw new HttpError(404, "That reward is not available.");
  if (m.status !== "active") throw new HttpError(403, "This account is suspended.");
  const need = TIERS.find((t) => t.id === reward.minTier) || TIERS[0];
  if (m.lifetime < need.min) throw new HttpError(403, `This reward unlocks at ${need.name}.`);
  if (reward.perUserLimit && m.redemptions.filter((r) => r.reward === reward.id && r.status !== "cancelled").length >= reward.perUserLimit)
    throw new HttpError(409, "You have already claimed the most of this reward that you can.");
  if (reward.stock !== null && reward.stock <= 0) throw new HttpError(409, "That reward is out of stock.");
  if (m.points < reward.cost) throw new HttpError(400, `You need ${fmt(reward.cost - m.points)} more points.`, { balance: m.points });

  const code = `MC-${randomCode(4)}-${randomCode(4)}`;
  applyPoints(m, -reward.cost, { kind: "redeem", desc: `Redeemed ${reward.name}` });
  m.redemptions.unshift({ id: code, reward: reward.id, name: reward.name, cost: reward.cost, at: new Date().toISOString(), status: "pending" });
  if (m.redemptions.length > 25) m.redemptions.length = 25;
  grantBadges(m);

  await saveMember(env, m);
  await env.USERS_KV.put(`rcode:${code}`, m.discordId, { expirationTtl: 60 * 60 * 24 * 365 });

  if (reward.stock !== null) {
    const live = cfg.rewards.map((r) => (r.id === reward.id ? { ...r, stock: Math.max(0, r.stock - 1) } : r));
    const stored = (await env.BOT_CONFIG_KV.get("cfg", { type: "json" })) || {};
    await env.BOT_CONFIG_KV.put("cfg", JSON.stringify({ ...stored, rewards: live }));
  }
  const pending = await readPending(env);
  pending.list.unshift({ code, discordId: m.discordId, name: m.displayName, reward: reward.name, cost: reward.cost, at: new Date().toISOString() });
  pending.list = pending.list.slice(0, 150);
  pending.redeemed = (pending.redeemed || 0) + 1;
  await env.BOT_CONFIG_KV.put(REDEEM_INDEX, JSON.stringify(pending));

  await log(env, "rewards", { title: "Reward redeemed", description: `${mention(m.discordId)} redeemed **${reward.name}**.`, color: COLOURS.ok, fields: [{ name: "Cost", value: `${fmt(reward.cost)} points`, inline: true }, { name: "Code", value: `\`${code}\``, inline: true }, { name: "Balance", value: fmt(m.points), inline: true }] });
  return { code, reward, balance: m.points };
}

export async function fulfil(env, code, by, note = "") {
  const id = await env.USERS_KV.get(`rcode:${code}`);
  if (!id) throw new HttpError(404, "No redemption found with that code.");
  const m = await getMember(env, id);
  if (!m) throw new HttpError(404, "That member no longer exists.");
  const r = m.redemptions.find((x) => x.id === code);
  if (!r) throw new HttpError(404, "That redemption is no longer on the member's record.");
  if (r.status === "fulfilled") throw new HttpError(409, "That reward was already processed.");
  r.status = "fulfilled";
  r.by = clean(by, 40);
  r.doneAt = new Date().toISOString();
  if (note) r.note = clean(note, 160);
  await saveMember(env, m, { index: false });
  const pending = await readPending(env);
  pending.list = pending.list.filter((p) => p.code !== code);
  await env.BOT_CONFIG_KV.put(REDEEM_INDEX, JSON.stringify(pending));
  await log(env, "rewards", { title: "Reward processed", description: `${r.name} for ${mention(m.discordId)} is done.`, color: COLOURS.ok, fields: [{ name: "Code", value: `\`${code}\``, inline: true }, { name: "By", value: by || "Staff", inline: true }] });
  await dm(env, id, { embeds: [{ title: "Your reward is ready", description: `**${r.name}** has been processed.${note ? `\n\n${clean(note, 160)}` : ""}`, color: COLOURS.ok, footer: { text: `Code ${code}` } }] });
  return { member: m, redemption: r };
}

/* ---------- staff point changes ---------- */

export async function staffAdjust(env, cfg, m, delta, reason, by) {
  if (!reason) throw new HttpError(400, "Give a reason so there is a record.");
  if (m.status !== "active" && delta > 0) throw new HttpError(403, "That account is suspended.");
  const res = applyPoints(m, delta, { kind: "adjust", desc: reason, by });
  await saveMember(env, m);
  await log(env, "points", {
    title: delta > 0 ? "Points given" : "Points removed",
    description: `${mention(m.discordId)}: ${reason}`,
    color: delta > 0 ? COLOURS.ok : COLOURS.warn,
    fields: [{ name: "Change", value: `${delta > 0 ? "+" : ""}${fmt(res.amount)}`, inline: true }, { name: "Balance", value: fmt(m.points), inline: true }, { name: "By", value: by || "Staff", inline: true }]
  });
  if (delta > 0) await notifyEarn(env, m, res, "You earned points", `**+${fmt(res.amount)}** points: ${reason}\nBalance: **${fmt(m.points)}**.`);
  return res;
}

export { publicMember, touchIndex, activeEvent, tierFor };
