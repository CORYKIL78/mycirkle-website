import http from "node:http";
import { createApi } from "./api.js";
import { createGateway } from "./gateway.js";
import { createTracker } from "./tracker.js";
import { log } from "./log.js";

const TOKEN = process.env.BOT_TOKEN;
const KEY = process.env.BOT_API_KEY;
const BASE = (process.env.WORKER_API_URL || "https://mycirkle-auth.marcusray.workers.dev").replace(/\/$/, "");
const PORT = Number(process.env.PORT || 3000);

if (!TOKEN || !KEY) {
  log.error("BOT_TOKEN and BOT_API_KEY are both required. See docs/SETUP.md.");
  process.exit(1);
}

const api = createApi({ baseUrl: BASE, key: KEY, log });
const tracker = createTracker({ api, log });
let config = { power: true, status: "MyCirkle Loyalty", activityType: 3, rotation: false, rotateSeconds: 60, statusList: [] };
let event = null;
let lastSync = null;
let rotateIndex = 0;
let rotateTimer = null;

function presence() {
  const list = config.rotation && config.statusList?.length ? config.statusList : [config.status || "MyCirkle Loyalty"];
  let name = list[rotateIndex % list.length];
  if (event) name = `${event.name} x${event.mult} points`;
  return { activities: [{ name, type: config.activityType ?? 3 }], status: config.power === false ? "invisible" : "online", since: null, afk: false };
}

const gateway = createGateway({
  token: TOKEN, log, getPresence: presence,
  onMessage: (m) => tracker.onMessage(m),
  onReady: () => syncNow()
});

async function syncNow() {
  const data = await api.safe(() => api.sync(), "sync");
  if (!data) return;
  config = { ...config, ...data.bot };
  event = data.event || null;
  tracker.configure({ memberIds: data.members, messageChannels: data.bot?.messageChannels });
  lastSync = new Date().toISOString();
  clearInterval(rotateTimer);
  if (config.rotation && config.statusList?.length > 1) rotateTimer = setInterval(() => { rotateIndex++; gateway.updatePresence(); }, Math.max(20, config.rotateSeconds || 60) * 1000);
  gateway.updatePresence();
  log.info(`synced: ${tracker.size} member(s), ${tracker.stats().channels} channel(s)`);
}

const syncTimer = setInterval(syncNow, 5 * 60_000);
const flushTimer = setInterval(() => tracker.flush(), 60_000);

const server = http.createServer((req, res) => {
  if (req.url === "/health" || req.url === "/") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", gateway: gateway.connected ? "connected" : "connecting", lastSync, ...tracker.stats(), uptime: Math.round(process.uptime()) }));
  } else { res.writeHead(404); res.end(); }
});
server.listen(PORT, () => log.info(`health check on :${PORT}`));

// Render's free web services sleep without outside traffic, so ping our own public address now and then.
if (process.env.RENDER_EXTERNAL_URL) setInterval(() => fetch(`${process.env.RENDER_EXTERNAL_URL}/health`).catch(() => {}), 10 * 60_000);

async function shutdown(signal) {
  log.info(`${signal} received, sending what is left and shutting down`);
  clearInterval(syncTimer); clearInterval(flushTimer); clearInterval(rotateTimer);
  gateway.stop();
  await tracker.flush().catch(() => {});
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (e) => log.error("unhandled rejection", e?.message || e));

gateway.start();
