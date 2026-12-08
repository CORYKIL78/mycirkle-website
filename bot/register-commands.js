// Publishes the slash commands in worker/src/discord/commands.js to Discord.
//   BOT_TOKEN=... APPLICATION_ID=... [GUILD_ID=...] node bot/register-commands.js
// With GUILD_ID the commands appear instantly in that server. Without it they are global (up to an hour).
import { COMMANDS } from "../worker/src/discord/commands.js";

const { BOT_TOKEN, APPLICATION_ID, GUILD_ID } = process.env;
if (!BOT_TOKEN || !APPLICATION_ID) {
  console.error("Set BOT_TOKEN and APPLICATION_ID first.");
  process.exit(1);
}

const url = GUILD_ID
  ? `https://discord.com/api/v10/applications/${APPLICATION_ID}/guilds/${GUILD_ID}/commands`
  : `https://discord.com/api/v10/applications/${APPLICATION_ID}/commands`;

const res = await fetch(url, { method: "PUT", headers: { Authorization: `Bot ${BOT_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(COMMANDS) });
if (!res.ok) {
  console.error(`Discord said ${res.status}:`, await res.text());
  process.exit(1);
}
const list = await res.json();
console.log(`Registered ${list.length} commands${GUILD_ID ? " for the server" : " globally"}:`);
console.log(list.map((c) => `  /${c.name}`).join("\n"));
console.log("\nThis replaces the old command list, so the product commands are removed.");
