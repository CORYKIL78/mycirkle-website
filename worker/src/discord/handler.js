import { clean, int } from "../lib/http.js";
import { COLOURS, dm, fmt, isStaffMember, log, mention, verifyDiscordSignature } from "../lib/discord.js";
import { dayKey } from "../lib/time.js";
import { TIERS, activeEvent, loadConfig, saveConfig } from "../loyalty/config.js";
import { getTodaysAwards } from "../loyalty/awards.js";
import { checkIn, getMember, leaderboard, publicMember, readIndex, saveMember } from "../loyalty/members.js";
import { fulfil, grantAward, notifyEarn, redeem, staffAdjust } from "../loyalty/service.js";

const FLAG_EPHEMERAL = 64;
const PUBLIC = new Set(["leaderboard", "awards"]);

const site = (env) => (env.SITE_URL || "https://my.cirkledevelopment.co.uk").replace(/\/$/, "");
const flat = (options = [], out = {}) => { for (const o of options) o.options ? flat(o.options, out) : (out[o.name] = o.value); return out; };
const sub = (i) => i.data.options?.find((o) => o.type === 1)?.name || null;
const caller = (i) => i.member?.user || i.user;
const button = (label, url) => ({ type: 1, components: [{ type: 2, style: 5, label, url }] });
const err = (text) => ({ embeds: [{ description: text, color: COLOURS.danger }] });
const embed = (title, description, extra = {}) => ({ embeds: [{ title, description, color: COLOURS.brand, footer: { text: "MyCirkle" }, ...extra }] });

function notMember(env, who) {
  return { ...err(`${who} does not have a MyCirkle account yet. Joining is free and takes under a minute.`), components: [button("Join MyCirkle", `${site(env)}/signin/`)] };
}

async function targetOf(env, i, options) {
  const id = options.user || caller(i).id;
  return { id, self: id === caller(i).id, m: await getMember(env, id), name: i.data.resolved?.users?.[id]?.username || "That person" };
}

/** Runs one slash command and returns the message to show. Kept free of Discord transport so it can be tested. */
export async function runCommand(env, i, ctx = { waitUntil: () => {} }) {
  const cfg = await loadConfig(env);
  const name = i.data.name;
  const o = flat(i.data.options);
  const me = caller(i);
  const staff = isStaffMember(i.member, env);
  const STAFF_ONLY = ["givepoints", "deductpoints", "award", "process", "event", "announce", "member"];
  if (STAFF_ONLY.includes(name) && !staff) return err("That command is for MyCirkle staff.");

  switch (name) {
    case "help":
      return embed("MyCirkle", "Earn points, climb the tiers and spend them on rewards.", {
        fields: [
          { name: "Everyone", value: "`/daily` check in\n`/balance` your points\n`/card` your loyalty card\n`/awards` today's awards\n`/rewards` and `/redeem`\n`/leaderboard` `/history` `/profile` `/streak`" },
          ...(staff ? [{ name: "Staff", value: "`/givepoints` `/deductpoints` `/award`\n`/process` `/event` `/announce` `/member`" }] : [])
        ]
      });

    case "link":
      return { ...embed("Join MyCirkle", "Sign in with your CirkleID to open an account. Your Discord and Roblox accounts come from your CirkleID, so there is nothing to type in."), components: [button("Open MyCirkle", `${site(env)}/signin/`)] };

    case "balance": case "profile": case "card": {
      const t = await targetOf(env, i, o);
      if (!t.m) return notMember(env, t.self ? "You" : t.name);
      const p = publicMember(t.m, cfg);
      const canSee = t.self || staff;
      const bar = (n) => "▰".repeat(Math.round(n * 10)) + "▱".repeat(10 - Math.round(n * 10));
      const fields = [
        { name: "Tier", value: p.tier.name, inline: true },
        { name: "Points", value: canSee ? fmt(p.points) : "Private", inline: true },
        { name: "Streak", value: `${p.streak} day${p.streak === 1 ? "" : "s"}`, inline: true }
      ];
      if (name !== "balance") fields.push({ name: "Lifetime", value: fmt(p.lifetime), inline: true }, { name: "Badges", value: String(p.badges.length), inline: true }, { name: "Member since", value: new Date(p.memberSince).toLocaleDateString("en-GB", { month: "short", year: "numeric" }), inline: true });
      if (name === "card" && t.self) fields.push({ name: "Card number", value: `\`${p.accountNumber}\`` });
      if (p.nextTier) fields.push({ name: `Next: ${p.nextTier.name}`, value: `${bar(p.tierProgress)} ${fmt(p.nextTier.remaining)} to go` });
      return { ...embed(name === "card" ? "MyCirkle card" : p.displayName, null, { fields, thumbnail: p.avatarUrl ? { url: p.avatarUrl } : undefined }), components: t.self ? [button("Open dashboard", `${site(env)}/app/`)] : [] };
    }

    case "daily": {
      const m = await getMember(env, me.id);
      if (!m) return notMember(env, "You");
      if (m.status !== "active") return err("Your account is suspended.");
      const r = checkIn(m, cfg, dayKey());
      if (r.already) return embed("Already checked in", `You are on a **${r.streak}-day** streak. Come back tomorrow.`);
      await saveMember(env, m);
      ctx.waitUntil(notifyEarn(env, m, r, null, null));
      return embed("Checked in", `**+${fmt(r.earned)}** points. You are on a **${r.streak}-day** streak.${r.bonus ? "\nStreak bonus added." : ""}${r.usedFreezes ? `\nA streak freeze kept your streak alive.` : ""}\nBalance: **${fmt(m.points)}**`);
    }

    case "streak": {
      const m = await getMember(env, me.id);
      if (!m) return notMember(env, "You");
      const p = publicMember(m, cfg);
      return embed("Your streak", `**${p.streak}** days now, best **${p.bestStreak}**.\nStreak freezes: **${p.freezes}** of 2. You earn one every 7 days and one is used automatically if you miss a day.`);
    }

    case "awards": {
      const t = await getTodaysAwards(env, cfg);
      return embed("Today's awards", t.awards.map((a) => `**${a.name}** (${a.points} pts)\n${a.desc}`).join("\n\n") || "No awards today.", { footer: { text: "Staff hand these out. They change every day." } });
    }

    case "rewards": {
      const m = await getMember(env, me.id);
      const lines = cfg.rewards.filter((r) => r.active).map((r) => {
        const need = TIERS.find((t) => t.id === r.minTier) || TIERS[0];
        const lock = m && m.lifetime < need.min ? ` · unlocks at ${need.name}` : "";
        return `**${r.name}** · ${fmt(r.cost)} pts${lock}\n${r.desc}`;
      });
      return { ...embed("Rewards", lines.join("\n\n") || "No rewards right now."), components: [button("Redeem on the dashboard", `${site(env)}/app/#/rewards`)] };
    }

    case "redeem": {
      const m = await getMember(env, me.id);
      if (!m) return notMember(env, "You");
      const out = await redeem(env, cfg, m, o.reward);
      return embed("Reward claimed", `**${out.reward.name}**\nYour code is \`${out.code}\`. Show it to staff to collect.\nBalance: **${fmt(out.balance)}**`, { color: COLOURS.ok });
    }

    case "leaderboard": {
      const board = leaderboard(await readIndex(env), o.period === "week" ? "week" : "all", me.id);
      const medal = ["🥇", "🥈", "🥉"];
      const lines = board.top.slice(0, 10).map((r) => `${medal[r.rank - 1] || `**${r.rank}.**`} ${r.name} · ${fmt(r.value)}`);
      return embed(board.period === "week" ? "Top this week" : "Top of all time", lines.join("\n") || "No one on the board yet.", { footer: { text: board.you ? `You are #${board.you.rank} of ${board.total}` : `${board.total} members` } });
    }

    case "history": {
      const m = await getMember(env, me.id);
      if (!m) return notMember(env, "You");
      const lines = m.ledger.slice(0, 10).map((e) => `${e.p > 0 ? "+" : ""}${fmt(e.p)} · ${e.d}`);
      return embed("Recent activity", lines.join("\n") || "Nothing yet. Try `/daily`.");
    }

    case "givepoints": case "deductpoints": {
      const t = await targetOf(env, i, o);
      if (!t.m) return notMember(env, t.name);
      const delta = int(o.points, 1, 100000, 0) * (name === "deductpoints" ? -1 : 1);
      const res = await staffAdjust(env, cfg, t.m, delta, clean(o.reason, 100), me.username);
      return embed(delta > 0 ? "Points given" : "Points removed", `${mention(t.id)} now has **${fmt(t.m.points)}** points (${res.amount > 0 ? "+" : ""}${fmt(res.amount)}).`, { color: delta > 0 ? COLOURS.ok : COLOURS.warn });
    }

    case "award": {
      const t = await targetOf(env, i, o);
      if (!t.m) return notMember(env, t.name);
      const r = await grantAward(env, cfg, t.m, o.award, me.username);
      return embed("Award given", `${mention(t.id)} received **${r.award.name}** (+${fmt(r.amount)} pts).`, { color: COLOURS.gold });
    }

    case "process": {
      const out = await fulfil(env, clean(o.code, 20).toUpperCase(), me.username, o.note);
      return embed("Reward processed", `**${out.redemption.name}** for ${mention(out.member.discordId)} is marked as handed over.`, { color: COLOURS.ok });
    }

    case "event": {
      if (sub(i) === "stop") { cfg.event = null; await saveConfig(env, cfg); await log(env, "staff", { title: "Bonus event ended", description: `By ${me.username}` }); return embed("Event ended", "Points are back to normal."); }
      const hours = int(o.hours, 1, 720, 24);
      const now = Date.now();
      cfg.event = { name: clean(o.name, 40), mult: Math.min(5, Math.max(1.1, Number(o.multiplier) || 2)), start: new Date(now).toISOString(), end: new Date(now + hours * 3600_000).toISOString() };
      await saveConfig(env, cfg);
      await log(env, "staff", { title: "Bonus event started", description: `${cfg.event.name} x${cfg.event.mult} for ${hours}h, by ${me.username}`, color: COLOURS.gold });
      return embed("Event started", `**${cfg.event.name}**: points are x${cfg.event.mult} for ${hours} hour${hours === 1 ? "" : "s"}.`, { color: COLOURS.gold });
    }

    case "announce": {
      const text = clean(o.text, 220);
      cfg.announcement = text ? { text, tone: "info", at: new Date().toISOString() } : null;
      await saveConfig(env, cfg);
      await log(env, "staff", { title: text ? "Announcement posted" : "Announcement cleared", description: text || undefined });
      return embed(text ? "Banner set" : "Banner cleared", text || "The dashboard banner is gone.");
    }

    case "member": {
      const t = await targetOf(env, i, o);
      if (!t.m) return notMember(env, t.name);
      const action = sub(i);
      if (action === "suspend" || action === "unsuspend") {
        t.m.status = action === "suspend" ? "suspended" : "active";
        if (action === "suspend") t.m.tokenVersion += 1;
        await saveMember(env, t.m, { force: true });
        await log(env, "staff", { title: action === "suspend" ? "Member suspended" : "Member reinstated", description: `${mention(t.id)} by ${me.username}${o.reason ? `\nReason: ${clean(o.reason, 100)}` : ""}`, color: COLOURS.warn });
        return embed(action === "suspend" ? "Suspended" : "Reinstated", `${mention(t.id)} is now ${t.m.status}.`);
      }
      const p = publicMember(t.m, cfg);
      return embed(p.displayName, null, { fields: [
        { name: "Status", value: p.status, inline: true }, { name: "Tier", value: p.tier.name, inline: true }, { name: "Points", value: fmt(p.points), inline: true },
        { name: "Lifetime", value: fmt(p.lifetime), inline: true }, { name: "Streak", value: String(p.streak), inline: true }, { name: "Redemptions", value: String(t.m.redemptions.length), inline: true },
        { name: "CirkleID", value: t.m.cirkleId || "Not linked yet", inline: true }, { name: "Roblox", value: t.m.robloxUsername || "None", inline: true }
      ] });
    }
    default:
      return err("I do not know that command yet.");
  }
}

async function autocomplete(env, i) {
  const cfg = await loadConfig(env);
  const focused = (i.data.options || []).flatMap((o) => o.options || [o]).find((o) => o.focused);
  const q = String(focused?.value || "").toLowerCase();
  let choices = [];
  if (i.data.name === "redeem") choices = cfg.rewards.filter((r) => r.active).map((r) => ({ name: `${r.name} (${r.cost} pts)`, value: r.id }));
  if (i.data.name === "award") choices = (await getTodaysAwards(env, cfg)).awards.map((a) => ({ name: `${a.name} (+${a.points})`, value: a.id }));
  return { type: 8, data: { choices: choices.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25) } };
}

async function followUp(i, payload) {
  await fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ allowed_mentions: { parse: [] }, ...payload })
  }).catch(() => {});
}

export async function handleInteraction(request, env, ctx) {
  const raw = await request.text();
  if (!(await verifyDiscordSignature(request, raw, env.DISCORD_PUBLIC_KEY))) return new Response("Bad signature", { status: 401 });
  const i = JSON.parse(raw);
  const reply = (obj) => new Response(JSON.stringify(obj), { headers: { "Content-Type": "application/json" } });

  if (i.type === 1) return reply({ type: 1 });
  if (i.type === 4) return reply(await autocomplete(env, i));
  if (i.type !== 2) return reply({ type: 4, data: { content: "Not supported.", flags: FLAG_EPHEMERAL } });

  // Defer straight away so slow work never hits Discord's three second limit.
  ctx.waitUntil((async () => {
    let out;
    try { out = await runCommand(env, i, ctx); }
    catch (e) { out = err(e?.status && e.status < 500 ? e.message : "Something went wrong. Please try again in a moment."); if (!e?.status) console.error("command failed", i.data?.name, e); }
    await followUp(i, out);
  })());
  return reply({ type: 5, data: { flags: PUBLIC.has(i.data.name) ? 0 : FLAG_EPHEMERAL } });
}
