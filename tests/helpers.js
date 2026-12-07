import worker from "../worker/src/index.js";
import { signToken } from "../worker/src/lib/crypto.js";

export class FakeKV {
  constructor() { this.m = new Map(); this.writes = 0; }
  async get(k, opt) { const v = this.m.get(k); if (v === undefined) return null; return (opt === "json" || opt?.type === "json") ? JSON.parse(v) : v; }
  async put(k, v) { this.writes++; this.m.set(k, typeof v === "string" ? v : String(v)); }
  async delete(k) { this.m.delete(k); }
  async list({ prefix = "", cursor, limit = 1000 } = {}) {
    const keys = [...this.m.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const page = keys.slice(start, start + limit);
    const done = start + limit >= keys.length;
    return { keys: page.map((name) => ({ name })), list_complete: done, cursor: done ? undefined : String(start + limit) };
  }
}

export const makeEnv = (extra = {}) => ({
  USERS_KV: new FakeKV(), BOT_CONFIG_KV: new FakeKV(),
  SESSION_SECRET: "test-secret-test-secret-test-secret", BOT_API_KEY: "bot-key", SITE_URL: "https://my.example.test",
  OWNER_CIDS: "CID-OWNER1", CIRKLEID_URL: "https://id.example.test", ...extra
});

export async function tokenFor(env, who = {}) {
  return signToken({ cid: "CID-USER01", did: "111111111111111111", name: "Test User", em: "t@example.test", av: null, dn: "tester", rn: "RobloxTester", rid: "99", tv: 0, exp: Math.floor(Date.now() / 1000) + 3600, ...who }, env.SESSION_SECRET);
}

export const ctx = { waitUntil: (p) => { Promise.resolve(p).catch(() => {}); } };

export async function api(env, method, path, { token, body, headers = {} } = {}) {
  const req = new Request(`https://api.example.test${path}`, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  const res = await worker.fetch(req, env, ctx);
  return { status: res.status, body: await res.json().catch(() => null) };
}
