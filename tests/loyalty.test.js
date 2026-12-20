import test from "node:test";
import assert from "node:assert/strict";
import { api, makeEnv, tokenFor } from "./helpers.js";
import { drawNext } from "../worker/src/loyalty/awards.js";
import { DEFAULT_AWARDS, tierFor } from "../worker/src/loyalty/config.js";
import { addDays } from "../worker/src/lib/time.js";
import { normalise, checkIn, applyPoints } from "../worker/src/loyalty/members.js";
import { DEFAULT_CONFIG } from "../worker/src/loyalty/config.js";

test("daily awards never repeat the previous day and cycle through the whole pool", () => {
  let state = null;
  let day = "2026-01-01";
  const seen = new Set();
  let prev = [];
  for (let i = 0; i < 120; i++) {
    state = drawNext(state, DEFAULT_AWARDS, 3, day);
    assert.equal(state.ids.length, 3);
    assert.equal(new Set(state.ids).size, 3, "no duplicates inside one day");
    assert.ok(state.ids.every((id) => !prev.includes(id)), `day ${i} repeats yesterday: ${state.ids} vs ${prev}`);
    state.ids.forEach((id) => seen.add(id));
    prev = state.ids;
    day = addDays(day, 1);
  }
  assert.equal(seen.size, DEFAULT_AWARDS.length, "every award gets featured eventually");
});

test("same day and same state always draws the same awards", () => {
  const a = drawNext({ day: "2026-01-01", ids: ["mentor"], bag: [], n: 4 }, DEFAULT_AWARDS, 3, "2026-01-02");
  const b = drawNext({ day: "2026-01-01", ids: ["mentor"], bag: [], n: 4 }, DEFAULT_AWARDS, 3, "2026-01-02");
  assert.deepEqual(a.ids, b.ids);
});

test("tiers use lifetime points so spending never demotes", () => {
  assert.equal(tierFor(0).id, "bronze");
  assert.equal(tierFor(500).id, "silver");
  assert.equal(tierFor(1000).id, "gold");
  assert.equal(tierFor(4000).id, "diamond");
  const m = normalise({ discordId: "1".repeat(18), points: 1200 });
  assert.equal(m.lifetime, 1200);
  applyPoints(m, -1000, { kind: "redeem", desc: "x" });
  assert.equal(m.points, 200);
  assert.equal(tierFor(m.lifetime).id, "gold");
});

test("streaks grow, freezes rescue a missed day, longer gaps reset", () => {
  const cfg = structuredClone(DEFAULT_CONFIG);
  const m = normalise({ discordId: "1".repeat(18) });
  let day = "2026-03-01";
  for (let i = 0; i < 7; i++) { checkIn(m, cfg, day); day = addDays(day, 1); }
  assert.equal(m.streak, 7);
  assert.equal(m.freezes, 1, "a freeze is earned on day 7");
  day = addDays(day, 1); // skip one day
  const r = checkIn(m, cfg, day);
  assert.equal(r.streak, 8, "the freeze kept the streak");
  assert.equal(m.freezes, 0);
  day = addDays(day, 4);
  assert.equal(checkIn(m, cfg, day).streak, 1, "no freeze left, so it resets");
  assert.equal(checkIn(m, cfg, day).already, true);
});

test("legacy V1 records are read without losing points", () => {
  const m = normalise({ discordId: "2".repeat(18), discordUsername: "old", fullName: "Old Member", points: 640, loginStreak: 5, lastLoginDate: "2026-01-01", timezone: "Europe/Dublin" });
  assert.equal(m.points, 640);
  assert.equal(m.streak, 5);
  assert.equal(m.tz, "Europe/Dublin");
  assert.equal(m.displayName, "Old Member");
});

test("sign-in, account creation, check-in and redeeming a reward end to end", async () => {
  const env = makeEnv();
  const token = await tokenFor(env);
  let r = await api(env, "GET", "/api/me", { token });
  assert.equal(r.status, 200);
  assert.equal(r.body.hasAccount, false);

  r = await api(env, "POST", "/api/account/create", { token, body: { terms: false } });
  assert.equal(r.status, 400);
  r = await api(env, "POST", "/api/account/create", { token, body: { terms: true } });
  assert.equal(r.status, 201);
  assert.equal(r.body.account.points, 35, "25 welcome + 10 for a linked Roblox account");
  r = await api(env, "POST", "/api/account/create", { token, body: { terms: true } });
  assert.equal(r.status, 409);

  r = await api(env, "POST", "/api/checkin", { token });
  assert.equal(r.status, 200);
  assert.equal(r.body.earned, 2);
  r = await api(env, "POST", "/api/checkin", { token });
  assert.equal(r.body.already, true);

  r = await api(env, "POST", "/api/redeem", { token, body: { rewardId: "20-off-product" } });
  assert.equal(r.status, 400, "cannot afford it");
  r = await api(env, "POST", "/api/redeem", { token, body: { rewardId: "nope" } });
  assert.equal(r.status, 404);
});

test("clients cannot choose their own reward price or touch points directly", async () => {
  const env = makeEnv();
  const token = await tokenFor(env);
  await api(env, "POST", "/api/account/create", { token, body: { terms: true } });
  assert.equal((await api(env, "POST", "/api/update-points", { token, body: { points: 99999 } })).status, 404);
  const r = await api(env, "POST", "/api/redeem", { token, body: { rewardId: "free-product", pointsCost: 1 } });
  assert.equal(r.status, 403, "tier lock applies, and the cost comes from the server");
});

test("manager routes need a manager, and managers can adjust points, award and process rewards", async () => {
  const env = makeEnv();
  const user = await tokenFor(env);
  await api(env, "POST", "/api/account/create", { token: user, body: { terms: true } });
  assert.equal((await api(env, "GET", "/api/manager/overview", { token: user })).status, 403);

  const mgr = await tokenFor(env, { cid: "CID-OWNER1", did: "222222222222222222", name: "Boss" });
  let r = await api(env, "GET", "/api/manager/overview", { token: mgr });
  assert.equal(r.status, 200);
  assert.equal(r.body.today.awards.length, 3);

  r = await api(env, "POST", "/api/manager/member/111111111111111111/points", { token: mgr, body: { delta: 600, reason: "Test grant" } });
  assert.equal(r.status, 200);
  assert.equal(r.body.member.points, 635);
  r = await api(env, "POST", "/api/manager/member/111111111111111111/points", { token: mgr, body: { delta: 5 } });
  assert.equal(r.status, 400, "a reason is required");

  const awardId = (await api(env, "GET", "/api/manager/overview", { token: mgr })).body.today.awards[0].id;
  r = await api(env, "POST", "/api/manager/award", { token: mgr, body: { discordId: "111111111111111111", awardId } });
  assert.equal(r.status, 200);
  r = await api(env, "POST", "/api/manager/award", { token: mgr, body: { discordId: "111111111111111111", awardId } });
  assert.equal(r.status, 409, "same award twice in a day is refused");
  r = await api(env, "POST", "/api/manager/award", { token: mgr, body: { discordId: "111111111111111111", awardId: "not-featured" } });
  assert.equal(r.status, 400);

  r = await api(env, "POST", "/api/redeem", { token: user, body: { rewardId: "20-off-product" } });
  assert.equal(r.status, 200);
  const code = r.body.code;
  r = await api(env, "GET", "/api/manager/redemptions", { token: mgr });
  assert.equal(r.body.list.length, 1);
  r = await api(env, "POST", "/api/manager/redemptions/fulfil", { token: mgr, body: { code } });
  assert.equal(r.status, 200);
  r = await api(env, "POST", "/api/manager/redemptions/fulfil", { token: mgr, body: { code } });
  assert.equal(r.status, 409);
});

test("rerolling the daily awards gives a different set", async () => {
  const env = makeEnv();
  const mgr = await tokenFor(env, { cid: "CID-OWNER1", did: null });
  const a = (await api(env, "GET", "/api/manager/overview", { token: mgr })).body.today.awards.map((x) => x.id);
  const b = (await api(env, "POST", "/api/manager/awards/reroll", { token: mgr })).body.today.awards.map((x) => x.id);
  assert.ok(b.every((id) => !a.includes(id)));
});

test("the bot only pays accounts that exist, in batches, with a daily cap", async () => {
  const env = makeEnv();
  const user = await tokenFor(env);
  await api(env, "POST", "/api/account/create", { token: user, body: { terms: true } });
  const key = { Authorization: "Bearer bot-key" };

  let r = await api(env, "GET", "/api/bot/sync", { headers: key });
  assert.deepEqual(r.body.members, ["111111111111111111"]);
  assert.equal((await api(env, "GET", "/api/bot/sync")).status, 401);

  const before = env.USERS_KV.writes;
  r = await api(env, "POST", "/api/bot/activity", { headers: key, body: { items: [{ discordId: "999999999999999999", messages: 50 }] } });
  assert.deepEqual(r.body.awarded, {});
  assert.equal(env.USERS_KV.writes, before, "strangers cause no writes");

  r = await api(env, "POST", "/api/bot/activity", { headers: key, body: { items: [{ discordId: "111111111111111111", messages: 10 }] } });
  assert.equal(r.body.awarded["111111111111111111"], 4);
  r = await api(env, "POST", "/api/bot/activity", { headers: key, body: { items: [{ discordId: "111111111111111111", messages: 300 }] } });
  const total = Object.values(r.body.awarded)[0] || 0;
  assert.ok(total <= 16, "daily cap of 20 base points holds");
  r = await api(env, "POST", "/api/bot/activity", { headers: key, body: { items: [{ discordId: "111111111111111111", messages: 300 }] } });
  assert.deepEqual(r.body.awarded, {});
});

test("CirkleID callback exchanges the code, links a legacy account and signs a session", async () => {
  const env = makeEnv();
  await env.USERS_KV.put("user:333333333333333333", JSON.stringify({ discordId: "333333333333333333", discordUsername: "legacy", fullName: "Legacy Person", points: 300, email: "old@example.test" }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/api/oauth/token")) {
      const sent = JSON.parse(init.body);
      assert.equal(sent.client_id, "mycirkle");
      assert.equal(sent.code_verifier, "v".repeat(60));
      return new Response(JSON.stringify({ access_token: "abc", user: { id: "CID-LEG001", email: "new@example.test", name: "Legacy Person", discord: { id: "333333333333333333", username: "legacy" }, roblox: { id: "5", username: "builder" } } }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
  try {
    let r = await api(env, "POST", "/api/auth/callback", { body: { code: "c", code_verifier: "v".repeat(60), redirect_uri: "https://evil.example/callback/" } });
    assert.equal(r.status, 400, "unknown return addresses are refused");
    r = await api(env, "POST", "/api/auth/callback", { body: { code: "c", code_verifier: "v".repeat(60), redirect_uri: "https://my.example.test/callback/" } });
    assert.equal(r.status, 200);
    assert.equal(r.body.hasAccount, true);
    const me = await api(env, "GET", "/api/me", { token: r.body.token });
    assert.equal(me.body.account.points, 300);
    assert.equal(await env.USERS_KV.get("cid:CID-LEG001"), "333333333333333333");
  } finally { globalThis.fetch = realFetch; }
});

test("a tampered or expired token is refused", async () => {
  const env = makeEnv();
  const token = await tokenFor(env);
  assert.equal((await api(env, "GET", "/api/me", { token: token.slice(0, -2) + "xx" })).status, 401);
  const old = await tokenFor(env, { exp: Math.floor(Date.now() / 1000) - 10 });
  assert.equal((await api(env, "GET", "/api/me", { token: old })).status, 401);
  assert.equal((await api(env, "GET", "/api/me")).status, 401);
});

test("signing out everywhere kills older tokens", async () => {
  const env = makeEnv();
  const token = await tokenFor(env);
  await api(env, "POST", "/api/account/create", { token, body: { terms: true } });
  assert.equal((await api(env, "POST", "/api/auth/signout-everywhere", { token })).status, 200);
  assert.equal((await api(env, "GET", "/api/me", { token })).status, 401);
});

test("referral codes reward both people", async () => {
  const env = makeEnv();
  const a = await tokenFor(env);
  const created = await api(env, "POST", "/api/account/create", { token: a, body: { terms: true } });
  const code = created.body.account.referralCode;
  const b = await tokenFor(env, { cid: "CID-USER02", did: "444444444444444444", name: "Second", dn: "second", rn: null, rid: null });
  const r = await api(env, "POST", "/api/account/create", { token: b, body: { terms: true, referralCode: code } });
  assert.equal(r.body.account.points, 25 + 75);
  const first = await api(env, "GET", "/api/me", { token: a });
  assert.equal(first.body.account.points, 35 + 75);
  assert.equal(first.body.account.referrals, 1);
});

test("leaderboard and public stats come from the index", async () => {
  const env = makeEnv();
  const a = await tokenFor(env);
  await api(env, "POST", "/api/account/create", { token: a, body: { terms: true } });
  const r = await api(env, "GET", "/api/leaderboard?period=all", { token: a });
  assert.equal(r.body.top.length, 1);
  assert.equal(r.body.you.rank, 1);
  const s = await api(env, "GET", "/api/public/stats");
  assert.equal(s.body.members, 1);
});

test("scheduled reindex finds every legacy member, skips side keys and keeps public stats accurate", async () => {
  const env = makeEnv();
  for (let i = 0; i < 95; i++) {
    const id = String(100000000000000000n + BigInt(i));
    await env.USERS_KV.put(`user:${id}`, JSON.stringify({ discordId: id, discordUsername: `u${i}`, fullName: `Member ${i}`, points: 10 }));
  }
  await env.USERS_KV.put("user:100000000000000001:redemptions", JSON.stringify([{ id: "x" }]));
  const { scheduledReindex } = await import("../worker/src/loyalty/members.js");
  for (let i = 0; i < 5; i++) await scheduledReindex(env);
  const snapshot = env.USERS_KV.m.get("index:members");
  for (let i = 0; i < 3; i++) await scheduledReindex(env);
  assert.equal(env.USERS_KV.m.get("index:members"), snapshot, "unchanged members must not rewrite the index");
  const { body } = await api(env, "GET", "/api/public/stats");
  assert.equal(body.members, 95);
  assert.equal(body.pointsEarned, 950);
  assert.equal(typeof body.awardsPerDay, "number");
});
