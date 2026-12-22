// Saves every MyCirkle member record to a local JSON file, straight from Cloudflare KV.
// Run on a computer where you are signed in to wrangler:  npm run backup
// The file contains personal data. Keep it private and never commit it.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const NS = "cb320b48606345bbbfac29139e5db68f"; // USERS_KV
const run = (args) => execFileSync("npx", ["wrangler", "kv", ...args, "--namespace-id", NS, "--remote"], { encoding: "utf8", maxBuffer: 1 << 28 });

const keys = JSON.parse(run(["key", "list", "--prefix", "user:"])).map((k) => k.name).filter((n) => /^user:\d{5,25}$/.test(n));
console.log(`Found ${keys.length} member records`);
const members = [];
for (const k of keys) {
  try { members.push(JSON.parse(run(["key", "get", k]))); } catch (e) { console.warn("Skipped", k, e.message.split("\n")[0]); }
}
const file = `mycirkle-members-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(file, JSON.stringify({ exportedAt: new Date().toISOString(), count: members.length, members }, null, 2));
console.log(`Saved ${members.length} members to ${file}`);
