import { scheduledReindex } from "./loyalty/members.js";
// MyCirkle V2 backend: one Cloudflare Worker, two KV namespaces, no paid services.
import { HttpError, json, corsHeaders, rateLimit } from "./lib/http.js";
import { authenticate } from "./routes/session.js";
import * as auth from "./routes/auth.js";
import * as member from "./routes/member.js";
import * as manager from "./routes/manager.js";
import * as bot from "./routes/bot.js";
import { handleInteraction } from "./discord/handler.js";

const ID = "([0-9]{5,25})";

/** [method, pattern, access, handler]. access: public | identity | member | manager */
const ROUTES = [
  ["GET", /^\/api\/health$/, "public", async () => json({ ok: true, service: "mycirkle", time: new Date().toISOString() })],
  ["GET", /^\/api\/public\/stats$/, "public", (c) => member.publicStats(c.env)],
  ["POST", /^\/api\/auth\/callback$/, "public", (c) => auth.callback(c.request, c.env, c.ip)],

  ["GET", /^\/api\/me$/, "identity", (c) => member.me(c)],
  ["POST", /^\/api\/auth\/signout-everywhere$/, "identity", (c) => auth.signOutEverywhere(c)],
  ["POST", /^\/api\/account\/create$/, "identity", (c) => member.create(c)],

  ["POST", /^\/api\/account\/update$/, "member", (c) => member.update(c)],
  ["GET", /^\/api\/account\/export$/, "member", (c) => member.exportData(c)],
  ["POST", /^\/api\/account\/delete$/, "member", (c) => member.remove(c)],
  ["POST", /^\/api\/checkin$/, "member", (c) => member.checkin(c)],
  ["POST", /^\/api\/redeem$/, "member", (c) => member.redeemReward(c)],
  ["GET", /^\/api\/leaderboard$/, "member", (c) => member.board(c, c.url)],

  ["GET", /^\/api\/manager\/overview$/, "manager", (c) => manager.overview(c)],
  ["GET", /^\/api\/manager\/members$/, "manager", (c) => manager.members(c, c.url)],
  ["GET", /^\/api\/manager\/export$/, "manager", (c) => manager.exportMembers(c)],
  ["POST", /^\/api\/manager\/reindex$/, "manager", (c) => manager.reindex(c, c.url)],
  ["GET", new RegExp(`^/api/manager/member/${ID}$`), "manager", (c, m) => manager.member(c, m[1])],
  ["POST", new RegExp(`^/api/manager/member/${ID}/points$`), "manager", (c, m) => manager.adjustPoints(c, m[1])],
  ["POST", new RegExp(`^/api/manager/member/${ID}/status$`), "manager", (c, m) => manager.setStatus(c, m[1])],
  ["DELETE", new RegExp(`^/api/manager/member/${ID}$`), "manager", (c, m) => manager.removeMember(c, m[1])],
  ["POST", /^\/api\/manager\/award$/, "manager", (c) => manager.giveAward(c)],
  ["POST", /^\/api\/manager\/awards\/reroll$/, "manager", (c) => manager.rerollAwards(c)],
  ["GET", /^\/api\/manager\/awards\/pool$/, "manager", (c) => manager.awardPoolGet(c)],
  ["POST", /^\/api\/manager\/awards\/pool$/, "manager", (c) => manager.awardPoolEdit(c)],
  ["GET", /^\/api\/manager\/rewards$/, "manager", (c) => manager.rewardsGet(c)],
  ["POST", /^\/api\/manager\/rewards$/, "manager", (c) => manager.rewardsEdit(c)],
  ["GET", /^\/api\/manager\/redemptions$/, "manager", (c) => manager.redemptions(c)],
  ["POST", /^\/api\/manager\/redemptions\/fulfil$/, "manager", (c) => manager.fulfilReward(c)],
  ["POST", /^\/api\/manager\/event$/, "manager", (c) => manager.setEvent(c)],
  ["POST", /^\/api\/manager\/announcement$/, "manager", (c) => manager.setAnnouncement(c)],
  ["POST", /^\/api\/manager\/maintenance$/, "manager", (c) => manager.setMaintenance(c)],
  ["POST", /^\/api\/manager\/earn$/, "manager", (c) => manager.earnRules(c)],
  ["GET", /^\/api\/manager\/bot$/, "manager", (c) => manager.botGet(c)],
  ["POST", /^\/api\/manager\/bot$/, "manager", (c) => manager.botEdit(c)],
  ["GET", /^\/api\/manager\/managers$/, "manager", (c) => manager.managersGet(c)],
  ["POST", /^\/api\/manager\/managers$/, "manager", (c) => manager.managersEdit(c)],
  ["GET", /^\/api\/manager\/audit$/, "manager", (c) => manager.auditList(c)],

  ["GET", /^\/api\/bot\/sync$/, "public", (c) => bot.sync(c.request, c.env)],
  ["POST", /^\/api\/bot\/activity$/, "public", (c) => bot.activity(c.request, c.env, c.ctx)],
  ["POST", /^\/api\/partner\/award$/, "public", (c) => bot.partnerAward(c.request, c.env)]
];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      if (url.pathname === "/interactions" && request.method === "POST") return await handleInteraction(request, env, ctx);

      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      if (!rateLimit(`all:${ip}`, 240, 60_000)) throw new HttpError(429, "Slow down a little and try again.");

      for (const [method, pattern, access, handler] of ROUTES) {
        if (method !== request.method) continue;
        const match = url.pathname.match(pattern);
        if (!match) continue;
        const c = { request, env, ctx, url, ip, waitUntil: (p) => ctx.waitUntil(p) };
        if (access !== "public") Object.assign(c, await authenticate(request, env, { member: access === "member", manager: access === "manager" }));
        const res = await handler(c, match);
        for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
        return res;
      }
      throw new HttpError(404, "Not found.");
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status >= 500) console.error("unhandled", url.pathname, e);
      return json({ error: status >= 500 ? "Something went wrong on our side. Please try again." : e.message, ...(e.extra || {}) }, status, cors);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(scheduledReindex(env).catch((e) => console.error("scheduled reindex", e)));
  }
};
