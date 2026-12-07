import WebSocket from "ws";

const GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";
const INTENT_GUILDS = 1 << 0;
const INTENT_GUILD_MESSAGES = 1 << 9; // message text (MESSAGE_CONTENT) is deliberately not requested
const FATAL = new Set([4004, 4010, 4011, 4012, 4013, 4014]);

/** A small, well behaved Discord gateway client: heartbeats with jitter, resumes, backs off, and stops on fatal errors. */
export function createGateway({ token, log, getPresence, onMessage, onReady }) {
  let ws = null;
  let hb = null;
  let hbAcked = true;
  let seq = null;
  let sessionId = null;
  let resumeUrl = null;
  let attempts = 0;
  let stopping = false;
  let reconnectTimer = null;

  const send = (op, d) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ op, d }));

  function stopHeartbeat() { clearInterval(hb); clearTimeout(hb); hb = null; }

  function connect() {
    if (stopping) return;
    clearTimeout(reconnectTimer);
    ws = new WebSocket(resumeUrl ? `${resumeUrl}/?v=10&encoding=json` : GATEWAY);
    ws.on("open", () => { attempts = 0; });
    ws.on("message", (raw) => { try { handle(JSON.parse(raw)); } catch (e) { log.warn("bad gateway frame", e.message); } });
    ws.on("error", (e) => log.warn("gateway error:", e.message));
    ws.on("close", (code) => {
      stopHeartbeat();
      if (stopping) return;
      if (FATAL.has(code)) { log.error(`Discord closed the connection with fatal code ${code}. Check the bot token and intents, then restart.`); process.exit(1); }
      if ([4007, 4009].includes(code)) { sessionId = null; resumeUrl = null; seq = null; }
      const wait = Math.min(60_000, 1000 * 2 ** Math.min(attempts++, 6)) + Math.random() * 1000;
      log.warn(`gateway closed (${code}), reconnecting in ${Math.round(wait / 1000)}s`);
      reconnectTimer = setTimeout(connect, wait);
    });
  }

  function handle({ op, t, s, d }) {
    if (s != null) seq = s;
    switch (op) {
      case 10: {
        stopHeartbeat();
        hbAcked = true;
        const beat = () => {
          if (!hbAcked) { log.warn("missed heartbeat ack, reconnecting"); ws.terminate(); return; }
          hbAcked = false;
          send(1, seq);
        };
        setTimeout(() => { beat(); hb = setInterval(beat, d.heartbeat_interval); }, d.heartbeat_interval * Math.random());
        if (sessionId && seq != null) send(6, { token, session_id: sessionId, seq });
        else send(2, { token, intents: INTENT_GUILDS | INTENT_GUILD_MESSAGES, properties: { os: "linux", browser: "mycirkle", device: "mycirkle" }, presence: getPresence() });
        break;
      }
      case 11: hbAcked = true; break;
      case 1: send(1, seq); break;
      case 7: ws.close(4000); break;
      case 9: if (!d) { sessionId = null; resumeUrl = null; seq = null; } setTimeout(() => ws.close(4009), 1000 + Math.random() * 4000); break;
      case 0:
        if (t === "READY") { sessionId = d.session_id; resumeUrl = d.resume_gateway_url; log.info(`online as ${d.user.username}`); onReady?.(d); }
        else if (t === "RESUMED") log.info("resumed");
        else if (t === "MESSAGE_CREATE") onMessage?.(d);
        break;
    }
  }

  return {
    start: connect,
    stop() { stopping = true; stopHeartbeat(); clearTimeout(reconnectTimer); try { ws?.close(1000); } catch { /* closing */ } },
    updatePresence: () => send(3, { ...getPresence() }),
    get connected() { return ws?.readyState === WebSocket.OPEN && !!sessionId; }
  };
}
