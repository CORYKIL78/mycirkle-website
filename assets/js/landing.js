import { API_URL, LINKS } from "./config.js";
import { icon, hydrateIcons } from "./icons.js";
import { wordmark, initTheme, toggleTheme, isDark, fmt, countUp, esc } from "./ui.js";

initTheme();
document.getElementById("wm").innerHTML = wordmark();
const tb = document.getElementById("themeBtn");
const paintTheme = () => { tb.innerHTML = icon(isDark() ? "sun" : "moon"); hydrateIcons(tb); };
paintTheme();
tb.addEventListener("click", () => { toggleTheme(); paintTheme(); });
document.getElementById("yr").textContent = new Date().getFullYear();

const TIERS = [["bronze", "Bronze", 0, "Earn points on every check-in and activity."], ["silver", "Silver", 500, "5% more points on everything you earn."], ["gold", "Gold", 1000, "10% more points and first look at new rewards."], ["platinum", "Platinum", 2000, "15% more points and a bigger streak bonus."], ["diamond", "Diamond", 4000, "25% more points, the top of the board."]];
document.getElementById("tierRow").innerHTML = TIERS.map(([id, n, min, d]) => `<div class="tier-card"><span class="tier-dot tier-${id}"></span><h3>${n}</h3><div class="min">${fmt(min)}+</div><p>${d}</p></div>`).join("");
const ECO = [["cube", "Cirkle Cloud", "Workspace for teams and schools.", LINKS.cloud], ["briefcase", "Cirkle Careers", "Roles across the group.", LINKS.careers], ["globe", "Glyde", "A browser with CirkleID built in.", LINKS.glyde], ["shield", "CirkleID", "One sign in for everything.", LINKS.id]];
document.getElementById("ecoRow").innerHTML = ECO.map(([i, n, d, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener"><i data-icon="${i === "briefcase" ? "list" : i}"></i><b>${n}</b><span>${d}</span></a>`).join("");

hydrateIcons(document);

fetch(`${API_URL}/api/public/stats`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => {
  if (!d || !(d.members > 0)) throw new Error("no data");
  countUp(document.getElementById("sMembers"), d.members);
  countUp(document.getElementById("sPoints"), d.pointsEarned || 0);
  if (d.awardsPerDay) document.getElementById("sAwards").textContent = d.awardsPerDay;
}).catch(() => { document.getElementById("live").hidden = true; });
