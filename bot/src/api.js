// Talks to the MyCirkle Worker. Every call has a timeout and never throws into the gateway loop.
export function createApi({ baseUrl, key, log }) {
  async function call(path, init = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      const res = await fetch(`${baseUrl}${path}`, { ...init, signal: ctl.signal, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": "mycirkle-bot/2.0" } });
      if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => "")}`.slice(0, 200));
      return await res.json();
    } finally { clearTimeout(timer); }
  }
  return {
    sync: () => call("/api/bot/sync"),
    activity: (items) => call("/api/bot/activity", { method: "POST", body: JSON.stringify({ items }) }),
    safe: async (fn, label) => { try { return await fn(); } catch (e) { log.warn(`${label} failed: ${e.message}`); return null; } }
  };
}
