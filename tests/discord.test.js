import test from "node:test";
import assert from "node:assert/strict";
import { api, ctx, makeEnv, tokenFor } from "./helpers.js";
import worker from "../worker/src/index.js";
import { runCommand } from "../worker/src/discord/handler.js";
import { COMMANDS } from "../worker/src/discord/commands.js";

const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");

async function signedRequest(env, keys, payload) {
  const ts = String(Date.now());
  const body = JSON.stringify(payload);
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(ts + body)));
  return new Request("https://api.example.test/interactions", { method: "POST", headers: { "X-Signature-Ed25519": hex(sig), "X-Signature-Timestamp": ts, "Content-Type": "application/json" }, body });
}

const cmd = (name, options = [], user = "111111111111111111", extra = {}) => ({
  type: 2, application_id: "app", token: "tok", member: { user: { id: user, username: "caller" }, roles: extra.roles || [], permissions: extra.permissions || "0" },
  data: { name, options, resolved: { users: { "555555555555555555": { username: "someone" } } } }
});

test("command definitions are valid for Discord", () => {
  const names = COMMANDS.map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const c of COMMANDS) { assert.ok(c.description.length <= 100, c.name); assert.match(c.name, /^[a-z0-9_-]{1,32}$/); }
  assert.ok(!names.includes("productembed") && !names.includes("removeproduct"), "product tools are gone");
});

test("requests without a valid Discord signature are rejected, and pings are answered", async () => {
  const keys = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const env = makeEnv({ DISCORD_PUBLIC_KEY: hex(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey))) });
  const bad = await worker.fetch(new Request("https://api.example.test/interactions", { method: "POST", body: "{}" }), env, ctx);
  assert.equal(bad.status, 401);
  const ok = await worker.fetch(await signedRequest(env, keys, { type: 1 }), env, ctx);
  assert.deepEqual(await ok.json(), { type: 1 });
});

test("slash commands defer, then edit the reply", async () => {
  const keys = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const env = makeEnv({ DISCORD_PUBLIC_KEY: hex(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey))) });
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: init?.body }); return new Response("{}"); };
  const pending = [];
  try {
    const res = await worker.fetch(await signedRequest(env, keys, cmd("help")), env, { waitUntil: (p) => pending.push(p) });
    const out = await res.json();
    assert.equal(out.type, 5);
    assert.equal(out.data.flags, 64, "private by default");
    await Promise.all(pending);
    assert.ok(calls.some((c) => c.url.includes("/webhooks/app/tok/messages/@original")));
  } finally { globalThis.fetch = realFetch; }
});

test("people without a MyCirkle account are never awarded or looked up", async () => {
  const env = makeEnv();
  let out = await runCommand(env, cmd("balance"));
  assert.match(out.embeds[0].description, /does not have a MyCirkle account/);
  assert.equal(out.components[0].components[0].url, "https://my.example.test/signin/");
  out = await runCommand(env, cmd("daily"));
  assert.match(out.embeds[0].description, /MyCirkle account/);
  const before = env.USERS_KV.writes;
  out = await runCommand(env, cmd("givepoints", [{ name: "user", value: "555555555555555555" }, { name: "points", value: 50 }, { name: "reason", value: "x" }], "222222222222222222", { permissions: "8" }));
  assert.match(out.embeds[0].description, /someone does not have a MyCirkle account/);
  assert.equal(env.USERS_KV.writes, before);
});

test("staff commands refuse non-staff and work for staff", async () => {
  const env = makeEnv();
  await api(env, "POST", "/api/account/create", { token: await tokenFor(env), body: { terms: true } });
  const give = [{ name: "user", value: "111111111111111111" }, { name: "points", value: 40 }, { name: "reason", value: "Helped out" }];
  let out = await runCommand(env, cmd("givepoints", give, "222222222222222222"));
  assert.match(out.embeds[0].description, /staff/);
  out = await runCommand(env, cmd("givepoints", give, "222222222222222222", { permissions: "8" }), ctx);
  assert.equal(out.embeds[0].title, "Points given");
  out = await runCommand(env, cmd("balance"));
  assert.ok(out.embeds[0].fields.some((f) => f.name === "Points" && f.value === "75"));
  out = await runCommand(env, cmd("daily"), ctx);
  assert.equal(out.embeds[0].title, "Checked in");
  await assert.rejects(runCommand(env, cmd("redeem", [{ name: "reward", value: "20-off-product" }])), /You need 423 more points/);
});
