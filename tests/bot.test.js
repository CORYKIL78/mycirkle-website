import test from "node:test";
import assert from "node:assert/strict";
import { createTracker } from "../bot/src/tracker.js";

const log = { info() {}, warn() {}, error() {} };
const msg = (id, channel = "c1", bot = false) => ({ author: { id, bot }, channel_id: channel, guild_id: "g" });

test("tracker ignores bots, other channels, DMs and anyone who is not a member", async () => {
  const sent = [];
  const api = { safe: async (fn) => fn(), activity: async (items) => { sent.push(items); return { awarded: {} }; } };
  const t = createTracker({ api, log });
  t.configure({ memberIds: ["m1"], messageChannels: ["c1"] });
  t.onMessage(msg("stranger"));
  t.onMessage(msg("m1", "other"));
  t.onMessage(msg("m1", "c1", true));
  t.onMessage({ author: { id: "m1" }, channel_id: "c1" });
  t.onMessage(msg("m1"));
  t.onMessage(msg("m1")); // inside the cooldown
  assert.deepEqual(t.stats(), { members: 1, channels: 1, pending: 1 });
  await t.flush();
  assert.deepEqual(sent, [[{ discordId: "m1", messages: 1 }]]);
});

test("a failed send is kept and retried, and batches stay at 20 members", async () => {
  let fail = true;
  const sent = [];
  const api = { safe: async (fn) => { try { return await fn(); } catch { return null; } }, activity: async (items) => { if (fail) throw new Error("down"); sent.push(items.length); return { awarded: {} }; } };
  const t = createTracker({ api, log });
  const ids = Array.from({ length: 45 }, (_, i) => `u${i}`);
  t.configure({ memberIds: ids, messageChannels: ["c1"] });
  ids.forEach((id) => t.onMessage(msg(id)));
  await t.flush();
  assert.equal(t.stats().pending, 45, "nothing lost while the Worker is down");
  fail = false;
  await t.flush();
  assert.deepEqual(sent, [20, 20, 5]);
  assert.equal(t.stats().pending, 0);
});
