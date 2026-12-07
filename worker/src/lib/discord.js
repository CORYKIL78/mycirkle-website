import { b64uEncode } from "./crypto.js";

export const COLOURS = { brand: 0x6a56f5, gold: 0xffb547, ok: 0x12a37f, warn: 0xf59e0b, danger: 0xd63e55 };
const API = "https://discord.com/api/v10";

const hex = (s) => Uint8Array.from(s.match(/.{1,2}/g).map((b) => parseInt(b, 16)));

export async function verifyDiscordSignature(request, rawBody, publicKey) {
  const sig = request.headers.get("X-Signature-Ed25519");
  const ts = request.headers.get("X-Signature-Timestamp");
  if (!sig || !ts || !publicKey) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(ts + rawBody));
  } catch {
    return false;
  }
}

async function bot(env, path, init = {}) {
  if (!env.DISCORD_BOT_TOKEN) return null;
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json", ...(init.headers || {}) }
  });
  return res;
}

/** Best-effort direct message. Members with DMs closed are simply skipped. */
export async function dm(env, userId, payload) {
  try {
    const ch = await bot(env, "/users/@me/channels", { method: "POST", body: JSON.stringify({ recipient_id: userId }) });
    if (!ch?.ok) return false;
    const { id } = await ch.json();
    const res = await bot(env, `/channels/${id}/messages`, { method: "POST", body: JSON.stringify(payload) });
    return !!res?.ok;
  } catch {
    return false;
  }
}

const HOOKS = {
  accounts: ["ACCOUNT_WEBHOOK", "LOGS_WEBHOOK"],
  points: ["POINTS_WEBHOOK", "LOGS_WEBHOOK"],
  rewards: ["REDEMPTION_WEBHOOK", "LOGS_WEBHOOK"],
  staff: ["LOGS_WEBHOOK"]
};

export async function log(env, kind, embed) {
  const name = (HOOKS[kind] || HOOKS.staff).find((n) => env[n]);
  if (!name) return;
  try {
    await fetch(env[name], {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ embeds: [{ color: COLOURS.brand, timestamp: new Date().toISOString(), footer: { text: "MyCirkle" }, ...embed }], allowed_mentions: { parse: [] } })
    });
  } catch { /* logging must never break a request */ }
}

export const mention = (id) => `<@${id}>`;
export const fmt = (n) => Number(n).toLocaleString("en-GB");

export function isStaffMember(member, env) {
  if (!member) return false;
  const role = env.MANAGER_ROLE_ID || "1436825229090623623";
  if ((member.roles || []).includes(role)) return true;
  try { return (BigInt(member.permissions || "0") & 0x8n) === 0x8n; } catch { return false; }
}

export { b64uEncode };
