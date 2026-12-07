import { mountAuthShell } from "./shell.js";
import { beginSignIn } from "./auth.js";
import { getToken } from "./api.js";
import { ic, esc, hydrateIcons, initTheme } from "./ui.js";

initTheme();
const params = new URLSearchParams(location.search);
const rawNext = params.get("next") || "/app/";
const next = /^\/(app|manager)\/[#\w/-]*$/.test(rawNext) ? rawNext : "/app/";
const err = params.get("e");

if (getToken() && !err) location.replace(next);

const shell = mountAuthShell(document.getElementById("root"), {
  title: "Your loyalty, in one place.",
  text: "Earn points every day, climb the tiers and spend them on rewards across everything Cirkle makes.",
  points: [["flame", "Check in daily and build a streak"], ["award", "Three new awards to chase every day"], ["gift", "Rewards that unlock as you rise through the tiers"]],
  card: `
    <h2>Welcome to MyCirkle</h2>
    <p>Use your CirkleID to sign in. New here? It will take you through creating one first, and your Discord and Roblox details come along automatically.</p>
    ${err ? `<div class="auth-alert">${ic("alert")}<span>${esc(err)}</span></div>` : ""}
    <button class="btn btn-primary btn-block" id="go" style="height:50px;font-size:15.5px">Continue with CirkleID ${ic("arrow")}</button>
    <p class="auth-note">One account for every Cirkle app. We never see your password.</p>`
});
hydrateIcons(shell.form);

document.getElementById("go").addEventListener("click", async () => {
  shell.loading(true, "Taking you to CirkleID");
  try { await beginSignIn(next); }
  catch { shell.loading(false); location.replace(`/signin/?e=${encodeURIComponent("Your browser could not start the sign-in. Try another browser.")}`); }
});
