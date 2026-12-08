import { API_URL, LINKS } from "./config.js";
import { icon, hydrateIcons } from "./icons.js";
import { wordmark, initTheme, toggleTheme, isDark, fmt, countUp, esc } from "./ui.js";

initTheme();
document.getElementById("wm").innerHTML = wordmark();
const tb = document.getElementById("themeBtn");
const paintTheme = () => (tb.innerHTML = icon(isDark() ? "sun" : "moon"));
paintTheme();
tb.addEventListener("click", () => { toggleTheme(); paintTheme(); });
document.getElementById("yr").textContent = new Date().getFullYear();

const TIERS = [["bronze", "Bronze", 0, "Everyone starts here."], ["silver", "Silver", 500, "Unlocks the free product reward."], ["gold", "Gold", 2000, "10% more from every check-in."], ["platinum", "Platinum", 6000, "25% more and early event access."], ["diamond", "Diamond", 15000, "50% more and a place at the top."]];
document.getElementById("tierRow").innerHTML = TIERS.map(([id, n, min, d]) => `<div class="tier-card"><span class="tier-dot tier-${id}"></span><h3>${n}</h3><div class="min">${fmt(min)}+</div><p>${d}</p></div>`).join("");
const ECO = [["cube", "Cirkle Cloud", "Workspace for teams and schools.", LINKS.cloud], ["briefcase", "Cirkle Careers", "Roles across the group.", LINKS.careers], ["globe", "Glyde", "A browser with CirkleID built in.", LINKS.glyde], ["shield", "CirkleID", "One sign in for everything.", LINKS.id]];
document.getElementById("ecoRow").innerHTML = ECO.map(([i, n, d, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener"><i data-icon="${i === "briefcase" ? "list" : i}"></i><b>${n}</b><span>${d}</span></a>`).join("");

hydrateIcons(document);

fetch(`${API_URL}/api/public/stats`).then((r) => r.json()).then((d) => {
  countUp(document.getElementById("sMembers"), d.members || 0);
  countUp(document.getElementById("sPoints"), d.pointsEarned || 0);
}).catch(() => { document.getElementById("sMembers").textContent = "Many"; document.getElementById("sPoints").textContent = "Lots"; });
