import { api, getToken, setToken } from "./api.js";
import { beginSignIn, signOut } from "./auth.js";
import { mountAuthShell } from "./shell.js";
import { $, $$, esc, fmt, ic, hydrateIcons, avatar, ago, toast, modal, drawer, confirmBox, busy, initTheme, toggleTheme, isDark, wordmark } from "./ui.js";

initTheme();
const root = $("#app");
let ME = null;
let view = "overview";
const NAV = [["overview", "Overview", "chart"], ["members", "Members", "users"], ["claims", "Claims", "gift"], ["awards", "Awards", "award"], ["rewards", "Rewards", "tag"], ["campaigns", "Campaigns", "megaphone"], ["bot", "Bot", "bolt"], ["team", "Team", "key"], ["audit", "Audit log", "list"]];
const TABS = ["overview", "members", "claims", "awards", "campaigns"];

/* ------------------------------------------------------------------ sign-in */

function signInScreen(message) {
  const shell = mountAuthShell(root, {
    variant: "manager",
    title: "Run the loyalty programme.",
    text: "See members, hand out awards, manage rewards and keep the bot tidy. Sign in with your CirkleID to continue.",
    points: [["award", "Daily awards that rotate on their own"], ["gift", "Approve claims in a couple of taps"], ["shield", "Every action is written to the audit log"]],
    card: `<h2>Manager sign in</h2><p>Only CirkleIDs on the team list can open this dashboard.</p>
      ${message ? `<div class="auth-alert">${ic("alert")}<span>${esc(message)}</span></div>` : ""}
      <button class="btn btn-primary btn-block" id="go" style="height:50px;font-size:15.5px">Continue with CirkleID ${ic("arrow")}</button>
      <p class="auth-note"><a href="/signin/">Member sign in</a></p>`
  });
  hydrateIcons(shell.form);
  $("#go").addEventListener("click", async () => { shell.loading(true, "Taking you to CirkleID"); try { await beginSignIn("/manager/"); } catch { shell.loading(false); } });
}

async function boot() {
  const err = new URLSearchParams(location.search).get("e");
  if (!getToken()) return signInScreen(err);
  try { ME = await api("/api/me"); }
  catch (e) { if (e.status === 401) { setToken(""); return signInScreen(); } return signInScreen(e.message); }
  if (!ME.isManager) { setToken(""); return signInScreen("That CirkleID is not on the manager team."); }
  renderShell();
  route();
}

/* ------------------------------------------------------------------ shell */

function renderShell() {
  root.innerHTML = `
  <div class="shell">
    <aside class="side" id="side">
      <a href="/manager/">${wordmark()}<span class="badge" style="margin:6px 0 0 8px">Manager</span></a>
      <nav class="nav">${NAV.map(([id, l, i]) => `<a href="#/${id}" data-view="${id}">${ic(i)}<span>${l}</span>${id === "claims" ? `<span class="count" id="claimCount" hidden></span>` : ""}</a>`).join("")}
        <div class="nav-label">Member side</div><a href="/app/">${ic("home")}<span>Member dashboard</span></a></nav>
      <div class="side-foot">
        <div class="me-chip">${avatar(ME.identity.name, ME.identity.avatarUrl)}<div style="min-width:0"><b>${esc(ME.identity.name || "Manager")}</b><span>${ME.isOwner ? "Owner" : "Manager"}</span></div></div>
        <button class="btn btn-ghost btn-sm" id="themeBtn">${ic(isDark() ? "sun" : "moon", "ic-sm")} Theme</button>
        <button class="btn btn-ghost btn-sm" id="outBtn">${ic("logout", "ic-sm")} Sign out</button>
      </div>
    </aside>
    <div style="min-width:0"><main class="main" id="main"></main></div>
  </div>
  <nav class="tabs-bottom">${TABS.map((id) => { const n = NAV.find((x) => x[0] === id); return `<a href="#/${id}" data-view="${id}">${ic(n[2])}<span>${n[1]}</span></a>`; }).join("")}</nav>`;
  hydrateIcons(root);
  $("#themeBtn").addEventListener("click", () => { toggleTheme(); renderShell(); route(); });
  $("#outBtn").addEventListener("click", () => signOut("/manager/"));
}
window.addEventListener("hashchange", () => ME && route());

const head = (t, s, a = "") => `<header class="top"><div><h1>${t}</h1>${s ? `<p>${s}</p>` : ""}</div><div class="top-actions">${a}</div></header>`;
const skeleton = `<div class="skel" style="height:220px"></div>`;

async function route() {
  const id = (location.hash.replace(/^#\//, "") || "overview").split("?")[0];
  view = NAV.some((n) => n[0] === id) ? id : "overview";
  $$("[data-view]").forEach((el) => el.classList.toggle("on", el.dataset.view === view));
  $("#side")?.classList.remove("open");
  const main = $("#main");
  main.innerHTML = `<div class="reveal">${skeleton}</div>`;
  document.title = `${NAV.find((n) => n[0] === view)[1]} · MyCirkle Manager`;
  try { await V[view](main); }
  catch (e) { if (e.status === 401 || e.status === 403) return boot(); main.innerHTML = `<div class="empty">${ic("alert")}<p>${esc(e.message)}</p><button class="btn btn-soft" onclick="location.reload()">Reload</button></div>`; }
  hydrateIcons(main);
  window.scrollTo({ top: 0 });
}

const iconPick = (cur) => `<select class="input" data-f="icon">${["award", "star", "heart", "sparkle", "crown", "target", "chat", "bolt", "cube", "flame", "gift", "trophy", "tag", "users", "globe"].map((i) => `<option ${i === cur ? "selected" : ""}>${i}</option>`).join("")}</select>`;
const val = (el, k) => el.querySelector(`[data-f="${k}"]`)?.value;

/* ------------------------------------------------------------------ views */

const V = {
  async overview(main) {
    const d = await api("/api/manager/overview");
    const s = d.stats;
    if (s.pending) { const c = $("#claimCount"); if (c) { c.hidden = false; c.textContent = s.pending; } }
    main.innerHTML = `<div class="reveal">${head("Overview", "How the programme is doing today.", `<button class="btn btn-soft" id="reindex">${ic("refresh", "ic-sm")} Rebuild member list</button>`)}
      ${d.maintenance ? `<div class="banner warn">${ic("alert")}<span>Maintenance mode is on. Members cannot see MyCirkle.</span></div>` : ""}
      ${d.event ? `<div class="banner event">${ic("sparkle")}<span><b>${esc(d.event.name)}</b> is live at x${d.event.mult}.</span></div>` : ""}
      <section class="grid-4" style="margin-bottom:16px">
        <div class="card stat"><span class="k">${ic("users", "ic-sm")} Members</span><span class="v">${fmt(s.members)}</span><span class="s">${s.suspended} suspended</span></div>
        <div class="card stat"><span class="k">${ic("star", "ic-sm")} Points held</span><span class="v">${fmt(s.circulating)}</span><span class="s">${fmt(s.lifetime)} earned ever</span></div>
        <div class="card stat"><span class="k">${ic("bolt", "ic-sm")} Earned this week</span><span class="v">${fmt(s.weekly)}</span><span class="s">Across all members</span></div>
        <div class="card stat"><span class="k">${ic("gift", "ic-sm")} Waiting claims</span><span class="v">${s.pending}</span><span class="s">${s.redeemed} handed over</span></div>
      </section>
      <section style="margin-bottom:16px">
        <div class="card-head"><div><h3>Today's awards</h3><p class="hint">${d.perDay} of ${d.poolSize} in the pool. They rotate every day at midnight UK time and never repeat the day before.</p></div><button class="btn btn-ghost btn-sm" id="reroll">${ic("refresh", "ic-sm")} Pick new ones</button></div>
        <div class="grid-3">${d.today.awards.map((a) => `<article class="card award"><span class="big">${ic(a.icon || "award", "ic-lg")}</span><span class="badge badge-gold pill">+${a.points}</span><div><h4>${esc(a.name)}</h4><p>${esc(a.desc)}</p></div><button class="btn btn-soft btn-sm" data-give="${esc(a.id)}">${ic("plus", "ic-sm")} Give to a member</button></article>`).join("")}</div>
      </section>
      <section class="grid-2">
        <div class="card"><div class="card-head"><h3>Tiers</h3></div>${Object.entries(s.tiers).map(([t, n]) => `<div class="item"><span class="tier-dot tier-${t}"></span><div class="meta"><b style="text-transform:capitalize">${t}</b></div><span class="num">${n}</span></div>`).join("")}</div>
        <div class="card"><div class="card-head"><h3>Top earners</h3></div>${d.top.length ? d.top.map((m, i) => `<div class="item"><span class="num faint" style="width:18px">${i + 1}</span><div class="meta"><b>${esc(m.name)}</b><span style="text-transform:capitalize">${m.tier}</span></div><span class="num">${fmt(m.lifetime)}</span></div>`).join("") : `<div class="empty"><p>No members yet.</p></div>`}</div>
        <div class="card" style="grid-column:1/-1"><div class="card-head"><h3>Recent staff actions</h3><a class="btn btn-ghost btn-sm" href="#/audit">All</a></div>${d.audit.length ? d.audit.map((a) => `<div class="item"><div class="meta"><b>${esc(a.action)}</b><span>${esc(a.by)} · ${ago(a.t)}${a.detail ? ` · ${esc(a.detail)}` : ""}</span></div></div>`).join("") : `<div class="empty"><p>Nothing yet.</p></div>`}</div>
      </section></div>`;
    $("#reroll").addEventListener("click", async (e) => { if (await confirmBox({ title: "Pick new awards?", body: "Today's three awards will be replaced. Members will see the new ones straight away.", confirm: "Pick new" })) busy(e.currentTarget, async () => { await api("/api/manager/awards/reroll", { method: "POST" }); toast("New awards picked"); route(); }); });
    $$("[data-give]", main).forEach((b) => b.addEventListener("click", () => giveAwardDialog(b.dataset.give)));
    $("#reindex").addEventListener("click", (e) => busy(e.currentTarget, async () => {
      let cursor = "", total = 0;
      for (let i = 0; i < 200; i++) { const r = await api(`/api/manager/reindex?cursor=${encodeURIComponent(cursor)}`, { method: "POST" }); total = r.count ?? total; if (r.done) break; cursor = r.cursor; }
      toast(`Member list rebuilt (${fmt(total)})`); route();
    }));
  },

  async members(main) {
    main.innerHTML = `<div class="reveal">${head("Members", "Search by name, Discord, Roblox or CirkleID.")}
      <div class="row" style="margin-bottom:14px"><div class="field grow"><input class="input" id="q" placeholder="Search members" autocomplete="off"></div><select class="input" id="sort" style="width:auto"><option value="lifetime">Lifetime</option><option value="points">Points</option><option value="name">Name</option></select></div>
      <section class="card" id="list">${skeleton}</section></div>`;
    let t;
    const load = async () => {
      const r = await api(`/api/manager/members?q=${encodeURIComponent($("#q").value)}&sort=${$("#sort").value}`);
      $("#list").innerHTML = r.members.length ? `<div class="list">${r.members.map((m) => `<button class="item" style="width:100%;background:none;border:0;text-align:left;cursor:pointer" data-id="${esc(m.id)}">${avatar(m.name, null)}<div class="meta"><b>${esc(m.name)}${m.suspended ? ` <span class="badge badge-danger">Suspended</span>` : ""}</b><span>${esc(m.username || m.id)}${m.roblox ? ` · ${esc(m.roblox)}` : ""} · <span style="text-transform:capitalize">${m.tier}</span></span></div><span class="num"><b>${fmt(m.points)}</b></span></button>`).join("")}</div><p class="hint" style="margin-top:10px">${r.total > 60 ? `Showing 60 of ${r.total}. Search to narrow down.` : `${r.total} member${r.total === 1 ? "" : "s"}`}</p>` : `<div class="empty">${ic("users")}<p>No members found. If you expected some, use Rebuild member list on the overview.</p></div>`;
      hydrateIcons($("#list"));
      $$("[data-id]", $("#list")).forEach((b) => b.addEventListener("click", () => memberDrawer(b.dataset.id)));
    };
    $("#q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 250); });
    $("#sort").addEventListener("change", load);
    load();
  },

  async claims(main) {
    const d = await api("/api/manager/redemptions");
    main.innerHTML = `<div class="reveal">${head("Claims", "Rewards members have spent points on and are waiting for.")}<section class="card">${d.list.length ? `<div class="list">${d.list.map((r) => `<div class="item"><span class="ico gold">${ic("gift")}</span><div class="meta"><b>${esc(r.reward)}</b><span>${esc(r.name)} · ${ago(r.at)} · <span class="mono">${esc(r.code)}</span></span></div><button class="btn btn-primary btn-sm" data-code="${esc(r.code)}">Mark handed over</button></div>`).join("")}</div>` : `<div class="empty">${ic("check")}<p>All caught up.</p></div>`}</section></div>`;
    $$("[data-code]", main).forEach((b) => b.addEventListener("click", () => busy(b, async () => { await api("/api/manager/redemptions/fulfil", { method: "POST", body: { code: b.dataset.code } }); toast("Marked as handed over"); route(); })));
  },

  async awards(main) {
    const d = await api("/api/manager/awards/pool");
    main.innerHTML = `<div class="reveal">${head("Awards pool", "Every award that can be featured. Switch off any you do not want in rotation.", `<button class="btn btn-primary" id="newAward">${ic("plus", "ic-sm")} New award</button>`)}
      <section class="card" style="margin-bottom:16px"><div class="row between"><div><b>Awards shown each day</b><p class="hint">Keep at least twice this many switched on so they can rotate.</p></div><select class="input" id="perDay" style="width:auto">${[1, 2, 3, 4, 5, 6].map((n) => `<option ${n === d.perDay ? "selected" : ""}>${n}</option>`).join("")}</select></div></section>
      <section class="card">${d.awards.map((a) => `<div class="toggle-row"><span style="display:flex;gap:12px;align-items:center"><span class="ico item" style="padding:0;border:0">${ic(a.icon || "award")}</span><span><b>${esc(a.name)} <span class="badge badge-gold">+${a.points}</span></b><span class="hint">${esc(a.desc)}</span></span></span><span class="row"><button class="btn btn-ghost btn-icon btn-sm" data-edit="${esc(a.id)}" aria-label="Edit">${ic("settings", "ic-sm")}</button><span class="switch"><input type="checkbox" data-tg="${esc(a.id)}" ${a.enabled ? "checked" : ""}><i></i></span></span></div>`).join("")}</section></div>`;
    $("#perDay").addEventListener("change", async (e) => { try { await api("/api/manager/awards/pool", { method: "POST", body: { action: "perDay", perDay: +e.target.value } }); toast("Saved"); } catch (x) { toast(x.message, "err"); route(); } });
    $$("[data-tg]", main).forEach((i) => i.addEventListener("change", async () => { try { await api("/api/manager/awards/pool", { method: "POST", body: { action: "toggle", id: i.dataset.tg } }); toast("Saved"); } catch (x) { i.checked = !i.checked; toast(x.message, "err"); } }));
    const editor = (a = {}) => {
      const dlg = modal(`<h2>${a.id ? "Edit" : "New"} award</h2><div class="stack" style="margin-top:14px"><div class="field"><label>Name</label><input class="input" data-f="name" maxlength="40" value="${esc(a.name || "")}"></div><div class="field"><label>Description</label><input class="input" data-f="desc" maxlength="120" value="${esc(a.desc || "")}"></div><div class="grid-2"><div class="field"><label>Points</label><input class="input" type="number" min="1" max="500" data-f="points" value="${a.points || 10}"></div><div class="field"><label>Icon</label>${iconPick(a.icon)}</div></div></div><div class="actions"><button class="btn btn-ghost" data-close>Cancel</button>${a.id && !a.builtin ? `<button class="btn btn-danger" id="aDel">Delete</button>` : ""}<button class="btn btn-primary" id="aSave">Save</button></div>`);
      const el = dlg.el;
      $("#aSave", el).addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/awards/pool", { method: "POST", body: { action: "upsert", award: { id: a.id, name: val(el, "name"), desc: val(el, "desc"), points: +val(el, "points"), icon: val(el, "icon") } } }); dlg.close?.(); toast("Saved"); route(); }));
      $("#aDel", el)?.addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/awards/pool", { method: "POST", body: { action: "delete", id: a.id } }); dlg.close?.(); toast("Deleted"); route(); }));
    };
    $("#newAward").addEventListener("click", () => editor());
    $$("[data-edit]", main).forEach((b) => b.addEventListener("click", () => { const a = d.awards.find((x) => x.id === b.dataset.edit); if (a) editor(a); }));
  },

  async rewards(main) {
    const d = await api("/api/manager/rewards");
    main.innerHTML = `<div class="reveal">${head("Rewards", "What members can spend points on.", `<button class="btn btn-primary" id="newR">${ic("plus", "ic-sm")} New reward</button>`)}
      <section class="card">${d.rewards.map((r) => `<div class="item"><span class="ico">${ic(r.icon)}</span><div class="meta"><b>${esc(r.name)} ${r.active ? "" : `<span class="badge">Hidden</span>`}</b><span>${fmt(r.cost)} pts · ${esc(r.minTier)}+ ${r.stock !== null ? `· ${r.stock} left` : ""} ${r.perUserLimit ? `· limit ${r.perUserLimit} each` : ""}</span></div><button class="btn btn-ghost btn-sm" data-edit="${esc(r.id)}">Edit</button></div>`).join("")}</section></div>`;
    const editor = (r = {}) => {
      const dlg = modal(`<h2>${r.id ? "Edit" : "New"} reward</h2><div class="stack" style="margin-top:14px"><div class="field"><label>Name</label><input class="input" data-f="name" maxlength="50" value="${esc(r.name || "")}"></div><div class="field"><label>Description</label><input class="input" data-f="desc" maxlength="140" value="${esc(r.desc || "")}"></div><div class="grid-2"><div class="field"><label>Cost (points)</label><input class="input" type="number" min="1" data-f="cost" value="${r.cost || 500}"></div><div class="field"><label>Lowest tier</label><select class="input" data-f="minTier">${["bronze", "silver", "gold", "platinum", "diamond"].map((t) => `<option ${t === (r.minTier || "bronze") ? "selected" : ""}>${t}</option>`).join("")}</select></div><div class="field"><label>Stock <span class="faint">(blank = unlimited)</span></label><input class="input" type="number" min="0" data-f="stock" value="${r.stock ?? ""}"></div><div class="field"><label>Limit per member <span class="faint">(0 = none)</span></label><input class="input" type="number" min="0" data-f="perUserLimit" value="${r.perUserLimit || 0}"></div></div><div class="field"><label>Icon</label>${iconPick(r.icon || "gift")}</div><label class="toggle-row"><span><b>Visible to members</b></span><span class="switch"><input type="checkbox" data-f="active" ${r.active === false ? "" : "checked"}><i></i></span></label></div><div class="actions"><button class="btn btn-ghost" data-close>Cancel</button>${r.id ? `<button class="btn btn-danger" id="rDel">Delete</button>` : ""}<button class="btn btn-primary" id="rSave">Save</button></div>`);
      const el = dlg.el;
      $("#rSave", el).addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/rewards", { method: "POST", body: { action: "upsert", reward: { id: r.id, name: val(el, "name"), desc: val(el, "desc"), cost: +val(el, "cost"), minTier: val(el, "minTier"), stock: val(el, "stock"), perUserLimit: +val(el, "perUserLimit"), icon: val(el, "icon"), active: el.querySelector('[data-f="active"]').checked } } }); dlg.close?.(); toast("Saved"); route(); }));
      $("#rDel", el)?.addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/rewards", { method: "POST", body: { action: "delete", id: r.id } }); dlg.close?.(); toast("Deleted"); route(); }));
    };
    $("#newR").addEventListener("click", () => editor());
    $$("[data-edit]", main).forEach((b) => b.addEventListener("click", () => editor(d.rewards.find((x) => x.id === b.dataset.edit))));
  },

  async campaigns(main) {
    const [o, bot] = await Promise.all([api("/api/manager/overview"), api("/api/me")]);
    const ev = o.event, an = o.announcement;
    const earn = bot.earn;
    main.innerHTML = `<div class="reveal">${head("Campaigns", "Events, announcements and the rules for earning.")}
      <div class="grid-2" style="align-items:start">
        <section class="card stack"><div class="card-head" style="margin:0"><h3>Bonus event</h3>${ev ? `<span class="badge badge-gold">Live x${ev.mult}</span>` : ""}</div>
          ${ev ? `<p class="muted"><b>${esc(ev.name)}</b> ends ${new Date(ev.end).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.</p><button class="btn btn-danger" id="evStop">End it now</button>` : `
          <div class="field"><label>Name</label><input class="input" id="evName" maxlength="40" value="Double points weekend"></div>
          <div class="grid-2"><div class="field"><label>Multiplier</label><input class="input" id="evMult" type="number" min="1.1" max="5" step="0.1" value="2"></div><div class="field"><label>Hours</label><input class="input" id="evHours" type="number" min="1" max="720" value="48"></div></div>
          <button class="btn btn-primary" id="evStart">${ic("sparkle", "ic-sm")} Start event</button>`}</section>
        <section class="card stack"><div class="card-head" style="margin:0"><h3>Announcement</h3></div>
          <div class="field"><label>Message shown on every member page</label><input class="input" id="anText" maxlength="220" value="${esc(an?.text || "")}" placeholder="Leave empty to clear"></div>
          <div class="field"><label>Style</label><select class="input" id="anTone">${["info", "ok", "warn"].map((t) => `<option ${an?.tone === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
          <button class="btn btn-primary" id="anSave">Save</button></section>
        <section class="card" style="grid-column:1/-1"><div class="card-head"><h3>Earning rules</h3></div>
          <div class="grid-3">${[["checkinBase", "Daily check-in"], ["streak7Bonus", "7 day bonus"], ["streak30Bonus", "30 day bonus"], ["welcomeBonus", "Welcome bonus"], ["robloxLinkBonus", "Roblox link bonus"], ["referralBonus", "Referral bonus"], ["msgThreshold", "Messages per payout"], ["msgPoints", "Points per payout"], ["msgDailyCap", "Daily message cap"]].map(([k, l]) => `<div class="field"><label>${l}</label><input class="input" type="number" min="0" data-earn="${k}" value="${earn[k]}"></div>`).join("")}</div>
          <button class="btn btn-primary" id="earnSave" style="margin-top:14px">Save rules</button></section>
        <section class="card" style="grid-column:1/-1"><label class="toggle-row" style="border:0;padding:0"><span><b>Maintenance mode</b><span class="hint">Hides MyCirkle from members. Managers can still get in.</span></span><span class="switch"><input type="checkbox" id="maint" ${o.maintenance ? "checked" : ""}><i></i></span></label></section>
      </div></div>`;
    $("#evStart")?.addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/event", { method: "POST", body: { name: $("#evName").value, mult: +$("#evMult").value, hours: +$("#evHours").value } }); toast("Event started"); route(); }));
    $("#evStop")?.addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/event", { method: "POST", body: { action: "stop" } }); toast("Event ended"); route(); }));
    $("#anSave").addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/announcement", { method: "POST", body: { text: $("#anText").value, tone: $("#anTone").value } }); toast("Saved"); }));
    $("#earnSave").addEventListener("click", (e) => busy(e.currentTarget, async () => { const body = {}; $$("[data-earn]", main).forEach((i) => (body[i.dataset.earn] = +i.value)); await api("/api/manager/earn", { method: "POST", body }); toast("Rules saved"); }));
    $("#maint").addEventListener("change", async (e) => { try { await api("/api/manager/maintenance", { method: "POST", body: { on: e.target.checked } }); toast(e.target.checked ? "Maintenance on" : "Maintenance off"); } catch (x) { e.target.checked = !e.target.checked; toast(x.message, "err"); } });
  },

  async bot(main) {
    const { bot } = await api("/api/manager/bot");
    main.innerHTML = `<div class="reveal">${head("Discord bot", "Presence, rotation and where activity points are earned.")}
      <div class="grid-2" style="align-items:start">
        <section class="card"><label class="toggle-row" style="padding-top:0"><span><b>Bot switched on</b><span class="hint">Off stops activity points and slash commands from paying out.</span></span><span class="switch"><input type="checkbox" id="power" ${bot.power ? "checked" : ""}><i></i></span></label>
          <label class="toggle-row"><span><b>Rotate status</b><span class="hint">Cycles through the list every few seconds.</span></span><span class="switch"><input type="checkbox" id="rot" ${bot.rotation ? "checked" : ""}><i></i></span></label>
          <div class="field" style="margin-top:12px"><label>Fixed status</label><input class="input" id="st" maxlength="60" value="${esc(bot.status || "")}"></div>
          <div class="field" style="margin-top:12px"><label>Activity type</label><select class="input" id="at">${[[0, "Playing"], [2, "Listening to"], [3, "Watching"], [5, "Competing in"]].map(([v, l]) => `<option value="${v}" ${v === bot.activityType ? "selected" : ""}>${l}</option>`).join("")}</select></div></section>
        <section class="card stack"><div class="field"><label>Rotation list <span class="faint">(one per line)</span></label><textarea class="input" id="sl" rows="5">${esc((bot.statusList || []).join("\n"))}</textarea></div>
          <div class="field"><label>Activity channel IDs <span class="faint">(one per line)</span></label><textarea class="input mono" id="ch" rows="4">${esc((bot.messageChannels || []).join("\n"))}</textarea><span class="hint">Members earn message points only in these channels. Leave empty to use none.</span></div>
          <button class="btn btn-primary" id="botSave">Save bot settings</button></section>
      </div></div>`;
    $("#botSave").addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const lines = (id) => $(id).value.split("\n").map((s) => s.trim()).filter(Boolean);
      await api("/api/manager/bot", { method: "POST", body: { power: $("#power").checked, rotation: $("#rot").checked, status: $("#st").value, activityType: +$("#at").value, statusList: lines("#sl"), messageChannels: lines("#ch") } });
      toast("Saved. The bot picks it up within five minutes.");
    }));
  },

  async team(main) {
    const d = await api("/api/manager/managers");
    main.innerHTML = `<div class="reveal">${head("Team", "CirkleIDs that can open this dashboard.")}
      <section class="card">${d.managers.length ? d.managers.map((m) => `<div class="item"><span class="ico">${ic("key")}</span><div class="meta"><b class="mono">${esc(m.cid)}</b><span>${esc(m.label || "Manager")} · added ${ago(m.at)}</span></div>${d.owner ? `<button class="btn btn-ghost btn-sm" data-rm="${esc(m.cid)}">Remove</button>` : ""}</div>`).join("") : `<div class="empty">${ic("key")}<p>Only owners are set up so far.</p></div>`}</section>
      ${d.owner ? `<section class="card stack" style="margin-top:16px"><h3>Add a manager</h3><div class="row row-wrap"><input class="input mono" id="cid" placeholder="CID-ABC123" style="flex:1;min-width:180px;text-transform:uppercase"><input class="input" id="lab" placeholder="Label (optional)" style="flex:1;min-width:160px"><button class="btn btn-primary" id="add">Add</button></div></section>` : `<p class="hint" style="margin-top:12px">Only owners can change this list.</p>`}</div>`;
    $("#add")?.addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/manager/managers", { method: "POST", body: { cid: $("#cid").value, label: $("#lab").value } }); toast("Added"); route(); }));
    $$("[data-rm]", main).forEach((b) => b.addEventListener("click", async () => { if (await confirmBox({ title: "Remove this manager?", body: b.dataset.rm, confirm: "Remove", danger: true })) { await api("/api/manager/managers", { method: "POST", body: { action: "remove", cid: b.dataset.rm } }); toast("Removed"); route(); } }));
  },

  async audit(main) {
    const d = await api("/api/manager/audit");
    main.innerHTML = `<div class="reveal">${head("Audit log", "The last 80 staff actions.")}<section class="card">${d.audit.length ? d.audit.map((a) => `<div class="item"><div class="meta"><b>${esc(a.action)}</b><span style="white-space:normal">${esc(a.by)} · ${ago(a.t)}${a.detail ? ` · ${esc(a.detail)}` : ""}</span></div></div>`).join("") : `<div class="empty"><p>Nothing yet.</p></div>`}</section></div>`;
  }
};

/* ------------------------------------------------------------------ dialogs */

async function memberDrawer(id) {
  const dr = drawer(`<div class="skel" style="height:300px"></div>`);
  try {
    const { member: m } = await api(`/api/manager/member/${encodeURIComponent(id)}`);
    const paint = (m) => {
      dr.el.innerHTML = `<div class="stack">
        <div class="row">${avatar(m.displayName, m.avatarUrl, "avatar-lg")}<div class="grow"><h2 style="font-size:22px">${esc(m.displayName)}</h2><span class="muted">${esc(m.discordUsername || m.discordId)}${m.status === "suspended" ? ` · <b style="color:var(--danger)">Suspended</b>` : ""}</span></div><button class="btn btn-ghost btn-icon" data-close aria-label="Close">${ic("x")}</button></div>
        <div class="grid-3"><div class="card stat"><span class="k">Points</span><span class="v">${fmt(m.points)}</span></div><div class="card stat"><span class="k">Lifetime</span><span class="v">${fmt(m.lifetime)}</span></div><div class="card stat"><span class="k">Tier</span><span class="v" style="font-size:20px;text-transform:capitalize">${esc(m.tier.name)}</span></div></div>
        <div class="list"><div class="item"><div class="meta"><b>Discord ID</b><span class="mono">${esc(m.discordId)}</span></div></div><div class="item"><div class="meta"><b>CirkleID</b><span class="mono">${esc(m.cirkleId || "Not signed in yet")}</span></div></div><div class="item"><div class="meta"><b>Roblox</b><span>${esc(m.robloxUsername || "Not linked")}</span></div></div><div class="item"><div class="meta"><b>Streak</b><span>${m.streak} days, ${m.freezes} freezes</span></div></div></div>
        <div class="card stack"><b>Adjust points</b><div class="row"><input class="input" id="dl" type="number" placeholder="+50 or -50"><input class="input" id="rs" placeholder="Reason" maxlength="120"></div><button class="btn btn-primary" id="adj">Apply</button></div>
        <div class="row row-wrap"><button class="btn btn-soft" id="give">${ic("award", "ic-sm")} Give award</button><button class="btn btn-ghost" id="sus">${m.status === "suspended" ? "Reinstate" : "Suspend"}</button><button class="btn btn-danger" id="rm">${ic("trash", "ic-sm")} Remove</button></div>
        <div><b>Recent activity</b><div class="list" style="margin-top:8px">${m.ledger.slice(0, 8).map((e) => `<div class="item"><div class="meta"><b>${esc(e.d)}</b><span>${ago(e.t)}</span></div><span class="pts num ${e.p > 0 ? "up" : "down"}">${e.p > 0 ? "+" : ""}${fmt(e.p)}</span></div>`).join("") || `<div class="empty"><p>None yet.</p></div>`}</div></div></div>`;
      hydrateIcons(dr.el);
      $("#adj", dr.el).addEventListener("click", (e) => busy(e.currentTarget, async () => { const r = await api(`/api/manager/member/${m.discordId}/points`, { method: "POST", body: { delta: +$("#dl", dr.el).value, reason: $("#rs", dr.el).value } }); toast("Points updated"); paint(r.member); }));
      $("#give", dr.el).addEventListener("click", () => giveAwardDialog(null, m.discordId, paint));
      $("#sus", dr.el).addEventListener("click", (e) => busy(e.currentTarget, async () => { const r = await api(`/api/manager/member/${m.discordId}/status`, { method: "POST", body: { status: m.status === "suspended" ? "active" : "suspended" } }); toast("Updated"); paint(r.member); }));
      $("#rm", dr.el).addEventListener("click", async () => { if (await confirmBox({ title: `Remove ${m.displayName}?`, body: "Their points and history are deleted for good.", confirm: "Remove", danger: true })) { await api(`/api/manager/member/${m.discordId}`, { method: "DELETE" }); dr.close?.(); toast("Removed"); route(); } });
    };
    paint(m);
  } catch (e) { dr.el.innerHTML = `<div class="empty">${ic("alert")}<p>${esc(e.message)}</p><button class="btn btn-soft" data-close>Close</button></div>`; hydrateIcons(dr.el); }
}

async function giveAwardDialog(awardId, memberId, after) {
  const pool = (await api("/api/manager/awards/pool")).awards.filter((a) => a.enabled);
  const dlg = modal(`<h2>Give an award</h2><div class="stack" style="margin-top:14px"><div class="field"><label>Discord ID</label><input class="input mono" id="gid" inputmode="numeric" value="${esc(memberId || "")}" placeholder="Member's Discord ID"></div><div class="field"><label>Award</label><select class="input" id="gaw">${pool.map((a) => `<option value="${esc(a.id)}" ${a.id === awardId ? "selected" : ""}>${esc(a.name)} (+${a.points})</option>`).join("")}</select></div></div><div class="actions"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="gGo">Give</button></div>`);
  $("#gGo", dlg.el).addEventListener("click", (e) => busy(e.currentTarget, async () => { const r = await api("/api/manager/award", { method: "POST", body: { discordId: $("#gid", dlg.el).value.trim(), awardId: $("#gaw", dlg.el).value } }); dlg.close?.(); toast(`${r.award}: +${r.earned} points`); after?.(r.member); }));
}

boot();
