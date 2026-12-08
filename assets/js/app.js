import { api, getToken, setToken, ApiError } from "./api.js";
import { signOut } from "./auth.js";
import { CIRKLEID_URL, LINKS } from "./config.js";
import { mountAuthShell } from "./shell.js";
import { $, $$, esc, fmt, ic, hydrateIcons, avatar, ago, dateLong, toast, modal, confirmBox, busy, countUp, copy, cardCode, initTheme, toggleTheme, isDark, wordmark } from "./ui.js";

initTheme();
const root = $("#app");
let S = null; // everything /api/me returned
let view = "home";

const NAV = [
  ["home", "Home", "home"], ["awards", "Awards", "award"], ["rewards", "Rewards", "gift"],
  ["board", "Leaderboard", "trophy"], ["activity", "Activity", "clock"], ["account", "Account", "user"]
];
const TABS = ["home", "awards", "rewards", "board", "account"];

/* ------------------------------------------------------------------ boot */

async function boot() {
  if (!getToken()) return location.replace("/signin/?next=/app/");
  try { S = await api("/api/me"); }
  catch (e) {
    if (e.status === 401) return location.replace("/signin/?next=/app/");
    if (e.data?.code === "maintenance" || e.status === 503) return renderBreak(e.message);
    return renderFail(e);
  }
  if (S.maintenance && !S.isManager) return renderBreak("MyCirkle is taking a short break. Please try again soon.");
  if (!S.hasAccount) return renderOnboarding();
  renderShell();
  route();
}

function renderBreak(msg) {
  root.innerHTML = `<div style="min-height:100dvh;display:grid;place-items:center;padding:24px;text-align:center"><div class="stack" style="align-items:center;max-width:380px">${wordmark()}<h2 style="font-size:26px;margin-top:10px">A short break</h2><p class="muted">${esc(msg)}</p><button class="btn btn-soft" onclick="location.reload()">Try again</button></div></div>`;
}
function renderFail(e) {
  root.innerHTML = `<div style="min-height:100dvh;display:grid;place-items:center;padding:24px;text-align:center"><div class="stack" style="align-items:center;max-width:380px">${wordmark()}<h2 style="font-size:24px;margin-top:10px">We could not load MyCirkle</h2><p class="muted">${esc(e.message)}</p><button class="btn btn-primary" onclick="location.reload()">Try again</button></div></div>`;
}

/* ------------------------------------------------------------------ onboarding */

function renderOnboarding() {
  const id = S.identity;
  const shell = mountAuthShell(root, {
    title: "Let's set up your card.",
    text: "It takes a few seconds. You will start with welcome points, and every day you come back adds to them.",
    points: [["gift", "Welcome points the moment you join"], ["link", "Bring a friend with their code and you both earn"], ["shield", "Your details come from CirkleID, nothing to retype"]],
    card: id.discordLinked ? `
      <h2>Welcome, ${esc((id.name || "there").split(" ")[0])}</h2>
      <p>Choose how MyCirkle should look after you.</p>
      <div class="field"><label for="ob-name">Display name</label><input class="input" id="ob-name" maxlength="40" value="${esc(id.name || "")}"></div>
      <div class="field"><label for="ob-ref">Friend's code <span class="faint">(optional)</span></label><input class="input mono" id="ob-ref" maxlength="24" placeholder="NAME-AB12" style="text-transform:uppercase"></div>
      <div>
        <label class="toggle-row"><span><b>Direct messages</b><span class="hint">Points, rewards and tier-ups on Discord.</span></span><span class="switch"><input type="checkbox" id="ob-dm" checked><i></i></span></label>
        <label class="toggle-row"><span><b>News and offers</b><span class="hint">Occasional updates from Cirkle.</span></span><span class="switch"><input type="checkbox" id="ob-mk"><i></i></span></label>
        <label class="toggle-row"><span><b>I accept the programme terms</b><span class="hint">Points have no cash value and can be changed to stop abuse.</span></span><span class="switch"><input type="checkbox" id="ob-terms"><i></i></span></label>
      </div>
      <button class="btn btn-primary btn-block" id="ob-go" style="height:50px;font-size:15.5px">Create my account</button>
      <p class="auth-note">Signed in as ${esc(id.email || id.cirkleId)} · <a href="#" id="ob-out">Not you?</a></p>` : `
      <h2>One more step</h2>
      <div class="auth-alert">${ic("alert")}<span>Your CirkleID does not have a Discord account linked yet. MyCirkle uses it to pay out points and send updates.</span></div>
      <a class="btn btn-primary btn-block" href="${CIRKLEID_URL}/account">Link Discord in CirkleID</a>
      <button class="btn btn-ghost btn-block" onclick="location.reload()">I have linked it</button>
      <p class="auth-note"><a href="#" id="ob-out">Sign out</a></p>`
  });
  hydrateIcons(shell.form);
  $("#ob-out")?.addEventListener("click", (e) => { e.preventDefault(); signOut("/signin/"); });
  $("#ob-go")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    if (!$("#ob-terms").checked) throw new Error("Switch on the terms to continue.");
    await api("/api/account/create", { method: "POST", body: { terms: true, displayName: $("#ob-name").value, referralCode: $("#ob-ref").value, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, prefs: { dm: $("#ob-dm").checked, marketing: $("#ob-mk").checked } } });
    shell.loading(true, "Setting up your card");
    S = await api("/api/me");
    setTimeout(() => { renderShell(); route(); confetti(); }, 900);
  }));
}

/* ------------------------------------------------------------------ shell */

function renderShell() {
  const a = S.account;
  root.innerHTML = `
  <div class="shell">
    <aside class="side" id="side">
      <a href="/" aria-label="MyCirkle home">${wordmark()}</a>
      <nav class="nav" aria-label="Main">
        ${NAV.map(([id, label, i]) => `<a href="#/${id}" data-view="${id}">${ic(i)}<span>${label}</span></a>`).join("")}
        ${S.isManager ? `<div class="nav-label">Staff</div><a href="/manager/">${ic("shield")}<span>Manager dashboard</span></a>` : ""}
      </nav>
      <div class="side-foot">
        <div class="me-chip">${avatar(a.displayName, a.avatarUrl)}<div class="grow" style="min-width:0"><b>${esc(a.displayName)}</b><span>${esc(a.tier.name)} · ${fmt(a.points)} pts</span></div></div>
        <button class="btn btn-ghost btn-sm" id="themeBtn">${ic(isDark() ? "sun" : "moon", "ic-sm")} Theme</button>
        <button class="btn btn-ghost btn-sm" id="outBtn">${ic("logout", "ic-sm")} Sign out</button>
      </div>
    </aside>
    <div style="min-width:0"><main class="main" id="main"></main></div>
  </div>
  <nav class="tabs-bottom" aria-label="Main">${TABS.map((id) => { const n = NAV.find((x) => x[0] === id); return `<a href="#/${id}" data-view="${id}">${ic(n[2])}<span>${n[1]}</span></a>`; }).join("")}</nav>`;
  hydrateIcons(root);
  $("#themeBtn").addEventListener("click", () => { toggleTheme(); renderShell(); route(); });
  $("#outBtn").addEventListener("click", () => signOut("/"));
}

window.addEventListener("hashchange", () => S?.hasAccount && route());

function route() {
  const id = (location.hash.replace(/^#\//, "") || "home").split("?")[0];
  view = NAV.some((n) => n[0] === id) ? id : "home";
  $$("[data-view]").forEach((el) => el.classList.toggle("on", el.dataset.view === view));
  $("#side")?.classList.remove("open");
  const main = $("#main");
  main.innerHTML = "";
  const v = VIEWS[view];
  main.insertAdjacentHTML("beforeend", `<div class="reveal">${v.html()}</div>`);
  hydrateIcons(main);
  v.after?.(main);
  window.scrollTo({ top: 0 });
  document.title = `${NAV.find((n) => n[0] === view)[1]} · MyCirkle`;
}

const head = (title, sub, actions = "") => `<header class="top"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div><div class="top-actions">${actions}</div></header>`;

function banners() {
  let out = "";
  if (S.announcement) out += `<div class="banner ${S.announcement.tone === "warn" ? "warn" : S.announcement.tone === "ok" ? "ok" : ""}">${ic("megaphone")}<span>${esc(S.announcement.text)}</span></div>`;
  if (S.event) out += `<div class="banner event">${ic("sparkle")}<span><b>${esc(S.event.name)}</b>: points are x${S.event.mult} right now.</span><small>Ends ${ago(S.event.end).includes("ago") ? "soon" : new Date(S.event.end).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</small></div>`;
  if (S.maintenance) out += `<div class="banner warn">${ic("alert")}<span>Maintenance mode is on. Only managers can see MyCirkle.</span></div>`;
  return out;
}

/* ------------------------------------------------------------------ views */

const greeting = () => { const h = new Date().getHours(); return h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

function weekStrip(a) {
  const done = a.checkedInToday ? ((a.streak - 1) % 7) + 1 : a.streak % 7;
  const todayIdx = a.checkedInToday ? done - 1 : done;
  return `<div class="week" aria-label="${a.streak} day streak">${Array.from({ length: 7 }, (_, i) => `<i class="${i < done ? "on" : ""} ${i === todayIdx ? "today" : ""}">${i < done ? ic("flame", "ic-sm") : i + 1}</i>`).join("")}</div>`;
}

function awardCard(a, got) {
  return `<article class="card award ${got ? "got" : ""}">
    <span class="big">${ic(a.icon || "award", "ic-lg")}</span>
    ${got ? `<span class="badge badge-ok pill">${ic("check", "ic-sm")} Received</span>` : `<span class="badge badge-gold pill">+${a.points}</span>`}
    <div><h4>${esc(a.name)}</h4><p>${esc(a.desc)}</p></div>
  </article>`;
}

function activityRows(list, limit = 99) {
  if (!list.length) return `<div class="empty">${ic("clock")}<p>Nothing yet. Check in to earn your first points.</p></div>`;
  const kindIcon = { checkin: "flame", award: "award", redeem: "gift", referral: "link", welcome: "sparkle", quest: "target", activity: "chat", adjust: "settings", partner: "bolt" };
  return `<div class="list">${list.slice(0, limit).map((e) => `<div class="item"><span class="ico ${e.p < 0 ? "bad" : e.k === "award" ? "gold" : ""}">${ic(kindIcon[e.k] || "star")}</span><div class="meta"><b>${esc(e.d)}</b><span>${ago(e.t)}${e.by ? ` · ${esc(e.by)}` : ""}</span></div><span class="pts num ${e.p > 0 ? "up" : e.p < 0 ? "down" : ""}">${e.p > 0 ? "+" : ""}${fmt(e.p)}</span></div>`).join("")}</div>`;
}

const VIEWS = {
  home: {
    html() {
      const a = S.account;
      return `${head(`${greeting()}, ${esc(a.displayName.split(" ")[0])}`, "Here is where your points stand today.")}
      ${banners()}
      <section class="hero">
        <div class="lcard" data-tier="${a.tier.id}">
          <div class="row"><span class="tier">${ic("star", "ic-sm")} ${esc(a.tier.name)}</span><span class="no">${a.multiplier > 1 ? `x${a.multiplier} boost` : ""}</span></div>
          <div><div class="bal-l">Points</div><div class="bal" id="bal" data-from="0">${fmt(a.points)}</div></div>
          <div class="foot"><div><div class="nm">${esc(a.displayName)}</div><div class="no">${esc(a.accountNumber)}</div></div>${cardCode(a.accountNumber)}</div>
        </div>
        <div class="card checkin">
          <div class="row between"><div><div class="label">Daily streak</div><div class="streak-num">${ic("flame")}${a.streak}<span class="muted" style="font-size:15px;font-weight:600">day${a.streak === 1 ? "" : "s"}</span></div></div>
            <span class="badge" title="Earned every 7 days, used automatically if you miss a day">${ic("shield", "ic-sm")} ${a.freezes} freeze${a.freezes === 1 ? "" : "s"}</span></div>
          ${weekStrip(a)}
          <button class="btn ${a.checkedInToday ? "btn-soft" : "btn-primary"} btn-block" id="checkin" ${a.checkedInToday ? "disabled" : ""}>${a.checkedInToday ? `${ic("check")} Checked in today` : `${ic("bolt")} Check in for +${S.earn.checkinBase}${a.multiplier > 1 ? " (boosted)" : ""}`}</button>
        </div>
      </section>

      <section class="card" style="margin-bottom:16px">
        <div class="card-head"><h3>${a.nextTier ? `${fmt(a.nextTier.remaining)} points to ${esc(a.nextTier.name)}` : "You are at the top tier"}</h3><a href="#/rewards" class="btn btn-ghost btn-sm">See rewards ${ic("chevron", "ic-sm")}</a></div>
        <div class="progress" role="progressbar" aria-valuenow="${Math.round(a.tierProgress * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:0" data-w="${Math.round(a.tierProgress * 100)}%"></i></div>
        <p class="hint" style="margin-top:10px">${esc(a.tier.perk)} Tiers use lifetime points, so spending never drops you down.</p>
      </section>

      <section class="grid-3" style="margin-bottom:16px">
        <div class="card stat"><span class="k">${ic("bolt", "ic-sm")} This week</span><span class="v">${fmt(a.weekPoints)}</span><span class="s">Resets on Monday</span></div>
        <div class="card stat"><span class="k">${ic("star", "ic-sm")} Lifetime</span><span class="v">${fmt(a.lifetime)}</span><span class="s">Member since ${dateLong(a.memberSince)}</span></div>
        <div class="card stat"><span class="k">${ic("award", "ic-sm")} Badges</span><span class="v">${a.badges.length}<span class="faint" style="font-size:16px"> / ${S.badgeCatalogue.length}</span></span><span class="s">Best streak ${a.bestStreak} days</span></div>
      </section>

      <section style="margin-bottom:16px">
        <div class="card-head"><div><h3>Today's awards</h3><p class="hint">Three new ones every day. Staff hand them out, so be where the action is.</p></div><a href="#/awards" class="btn btn-ghost btn-sm">All ${ic("chevron", "ic-sm")}</a></div>
        <div class="grid-3">${S.today.awards.map((x) => awardCard(x, a.awardsToday.includes(x.id))).join("")}</div>
      </section>

      <section class="card">
        <div class="card-head"><h3>Recent activity</h3><a href="#/activity" class="btn btn-ghost btn-sm">See all ${ic("chevron", "ic-sm")}</a></div>
        ${activityRows(a.ledger, 5)}
      </section>`;
    },
    after(m) {
      const a = S.account;
      requestAnimationFrame(() => { const b = $(".progress > i", m); if (b) b.style.width = b.dataset.w; });
      countUp($("#bal", m), a.points);
      $("#checkin", m)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
        const r = await api("/api/checkin", { method: "POST" });
        if (r.already) return toast("You have already checked in today.");
        S.account = r.account;
        toast(`+${r.earned} points. ${r.streak}-day streak.${r.usedFreezes ? " A freeze saved your streak." : ""}`);
        if (r.bonus || r.tierUp || r.badges?.length) confetti();
        if (r.tierUp) toast(`You reached ${r.tierUp}.`);
        renderShell(); route();
      }));
    }
  },

  awards: {
    html() {
      const a = S.account;
      const earned = new Set(a.badges.map((b) => b.id));
      const e = S.earn;
      return `${head("Awards", "Featured awards change every day and never repeat back to back.")}
      ${banners()}
      <section style="margin-bottom:20px"><div class="grid-3">${S.today.awards.map((x) => awardCard(x, a.awardsToday.includes(x.id))).join("")}</div>
        <p class="hint" style="margin-top:12px">Earned with a tier boost, so Gold members get 10% more. New awards arrive at midnight UK time.</p></section>

      <section class="card" style="margin-bottom:20px">
        <div class="card-head"><h3>Ways to earn</h3></div>
        <div class="list">
          ${[
            ["flame", "Daily check-in", `${e.checkinBase} points a day, plus ${e.streak7Bonus} every 7th day and ${e.streak30Bonus} every 30th.`],
            ["award", "Daily awards", "Staff give these for helping, building and showing up. Check which three are live today."],
            ["chat", "Be active on Discord", `${e.msgPoints} points for every ${e.msgThreshold} messages in the activity channels, up to ${e.msgDailyCap} a day.`],
            ["link", "Bring a friend", `Share your code. You both get ${e.referralBonus} points when they join.`],
            ["cube", "Link Roblox", `${e.robloxLinkBonus} points when you open your account with Roblox linked in CirkleID.`],
            ["sparkle", "Bonus events", "Staff run double points events from time to time. Look out for the banner."]
          ].map(([i, t, d]) => `<div class="item"><span class="ico">${ic(i)}</span><div class="meta"><b>${t}</b><span style="white-space:normal">${esc(d)}</span></div></div>`).join("")}
        </div>
      </section>

      <section class="card" style="margin-bottom:20px">
        <div class="card-head"><h3>Recently featured</h3></div>
        ${S.today.recent.length ? `<div class="list">${S.today.recent.map((r) => `<div class="item"><span class="ico">${ic("calendar")}</span><div class="meta"><b>${new Date(r.day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}</b><span style="white-space:normal">${esc(r.awards.join(", "))}</span></div></div>`).join("")}</div>` : `<div class="empty">${ic("calendar")}<p>History starts tomorrow.</p></div>`}
      </section>

      <section class="card">
        <div class="card-head"><h3>Badges</h3><span class="badge">${earned.size} of ${S.badgeCatalogue.length}</span></div>
        <div class="badges">${S.badgeCatalogue.map((b) => `<div class="badge-t ${earned.has(b.id) ? "" : "off"}">${ic(b.icon)}<b>${esc(b.name)}</b><span>${esc(b.desc)}</span></div>`).join("")}</div>
      </section>`;
    }
  },

  rewards: {
    html() {
      const a = S.account;
      return `${head("Rewards", `You have <b class="num">${fmt(a.points)}</b> points to spend.`)}
      ${banners()}
      <section class="grid-3" style="margin-bottom:20px">
        ${S.rewards.map((r) => `<article class="card reward ${r.locked || r.soldOut ? "locked" : ""}">
          <div class="top-r"><span class="big">${ic(r.icon, "ic-lg")}</span>${r.locked ? `<span class="badge">${ic("lock", "ic-sm")} ${esc(r.minTierName)}</span>` : r.soldOut ? `<span class="badge badge-danger">Sold out</span>` : r.stock !== null ? `<span class="badge badge-warn">${r.stock} left</span>` : ""}</div>
          <div><h4>${esc(r.name)}</h4></div><p>${esc(r.desc)}</p>
          <div class="row between"><span class="cost num">${fmt(r.cost)}<span class="faint" style="font-size:13px;font-weight:600"> pts</span></span>
          <button class="btn btn-sm ${a.points >= r.cost && !r.locked && !r.soldOut ? "btn-primary" : "btn-ghost"}" data-redeem="${esc(r.id)}" ${r.locked || r.soldOut ? "disabled" : ""}>${a.points >= r.cost ? "Redeem" : `${fmt(r.cost - a.points)} to go`}</button></div>
        </article>`).join("")}
      </section>
      <section class="card">
        <div class="card-head"><h3>Your claims</h3></div>
        ${a.redemptions.length ? `<div class="list">${a.redemptions.map((r) => `<div class="item"><span class="ico ${r.status === "fulfilled" ? "ok" : "gold"}">${ic(r.status === "fulfilled" ? "check" : "clock")}</span><div class="meta"><b>${esc(r.name)}</b><span>${ago(r.at)} · <span class="mono">${esc(r.id)}</span></span></div><span class="badge ${r.status === "fulfilled" ? "badge-ok" : "badge-warn"}">${r.status === "fulfilled" ? "Handed over" : "Waiting for staff"}</span><button class="btn btn-ghost btn-icon btn-sm" data-copy="${esc(r.id)}" aria-label="Copy code">${ic("copy", "ic-sm")}</button></div>`).join("")}</div>` : `<div class="empty">${ic("gift")}<p>Nothing claimed yet.</p></div>`}
        <p class="hint" style="margin-top:12px">Show your code to staff in Discord to collect. They will mark it as handed over.</p>
      </section>`;
    },
    after(m) {
      $$("[data-redeem]", m).forEach((b) => b.addEventListener("click", async () => {
        const r = S.rewards.find((x) => x.id === b.dataset.redeem);
        if (S.account.points < r.cost) return toast(`You need ${fmt(r.cost - S.account.points)} more points.`, "err");
        if (!(await confirmBox({ title: `Redeem ${r.name}?`, body: `This spends ${fmt(r.cost)} points. You will get a code to show staff.`, confirm: "Redeem" }))) return;
        await busy(b, async () => {
          const out = await api("/api/redeem", { method: "POST", body: { rewardId: r.id } });
          S.account = out.account;
          S.rewards = (await api("/api/me")).rewards;
          confetti();
          const dlg = modal(`<div style="text-align:center"><span class="big" style="width:56px;height:56px;border-radius:18px;background:var(--ok-bg);color:var(--ok);display:inline-grid;place-items:center">${ic("check", "ic-lg")}</span><h2 style="margin-top:14px">${esc(out.reward)} is yours</h2><p class="muted">Show this code to staff to collect it.</p></div><div class="code-box"><code>${esc(out.code)}</code><button class="btn btn-soft btn-sm" id="cc">${ic("copy", "ic-sm")} Copy</button></div><div class="actions"><button class="btn btn-primary" data-close>Done</button></div>`);
          $("#cc", dlg.el).addEventListener("click", () => copy(out.code));
          renderShell(); route();
        });
      }));
      $$("[data-copy]", m).forEach((b) => b.addEventListener("click", () => copy(b.dataset.copy)));
    }
  },

  board: {
    html() {
      return `${head("Leaderboard", "See who is earning the most.", `<div class="seg" id="seg"><button data-p="week" class="on">This week</button><button data-p="all">All time</button></div>`)}
      ${banners()}<section class="card" id="boardBox"><div class="skel" style="height:240px"></div></section>`;
    },
    async after(m) {
      const load = async (p) => {
        $$("#seg button", m).forEach((b) => b.classList.toggle("on", b.dataset.p === p));
        const box = $("#boardBox", m);
        try {
          const d = await api(`/api/leaderboard?period=${p}`);
          box.innerHTML = d.top.length ? d.top.map((r) => `<div class="board-row ${r.me ? "me" : ""}"><span class="rk">${r.rank}</span>${avatar(r.name, null)}<div class="grow"><b>${esc(r.name)}</b><div class="row" style="gap:6px"><span class="tier-dot tier-${r.tier}"></span><span class="muted" style="font-size:13px;text-transform:capitalize">${r.tier}</span></div></div><span class="pts num">${fmt(r.value)}</span></div>`).join("") + (d.you && !d.top.some((r) => r.me) ? `<div class="board-row me"><span class="rk">${d.you.rank}</span>${avatar(S.account.displayName, S.account.avatarUrl)}<div class="grow"><b>You</b></div><span class="pts num">${fmt(d.you.value)}</span></div>` : "") : `<div class="empty">${ic("trophy")}<p>${p === "week" ? "No points earned this week yet. Be the first." : "Nobody on the board yet."}</p></div>`;
        } catch (e) { box.innerHTML = `<div class="empty">${ic("alert")}<p>${esc(e.message)}</p></div>`; }
        hydrateIcons(box);
      };
      $$("#seg button", m).forEach((b) => b.addEventListener("click", () => load(b.dataset.p)));
      load("week");
    }
  },

  activity: {
    html() { return `${head("Activity", "Your latest 30 points movements.")}${banners()}<section class="card">${activityRows(S.account.ledger)}</section>`; }
  },

  account: {
    html() {
      const a = S.account, id = S.identity;
      const row = (icn, t, sub, right) => `<div class="item"><span class="ico">${ic(icn)}</span><div class="meta"><b>${t}</b><span>${sub}</span></div>${right}</div>`;
      return `${head("Account", "Your details, connections and privacy.")}${banners()}
      <div class="grid-2" style="align-items:start">
        <section class="card stack">
          <div class="card-head" style="margin:0"><h3>Profile</h3></div>
          <div class="row">${avatar(a.displayName, a.avatarUrl, "avatar-lg")}<div class="grow"><b style="font-size:18px">${esc(a.displayName)}</b><div class="muted">${esc(a.tier.name)} member since ${dateLong(a.memberSince)}</div></div></div>
          <div class="field"><label for="ac-name">Display name</label><div class="row"><input class="input" id="ac-name" maxlength="40" value="${esc(a.displayName)}"><button class="btn btn-soft" id="ac-save">Save</button></div><span class="hint">Shown on the leaderboard and in Discord.</span></div>
          <div class="field"><label>Card number</label><div class="row"><code class="mono grow">${esc(a.accountNumber)}</code><button class="btn btn-ghost btn-sm" data-copy="${esc(a.accountNumber)}">${ic("copy", "ic-sm")} Copy</button></div></div>
        </section>

        <section class="card">
          <div class="card-head"><h3>Invite friends</h3></div>
          <p class="muted" style="margin-bottom:14px">You both get ${S.earn.referralBonus} points when a friend joins with your code. ${a.referrals ? `<b>${a.referrals}</b> joined so far.` : ""}</p>
          <div class="code-box" style="margin:0"><code>${esc(a.referralCode || "")}</code><button class="btn btn-soft btn-sm" data-copy="${esc(a.referralCode || "")}">${ic("copy", "ic-sm")} Copy</button></div>
          <button class="btn btn-ghost btn-block" style="margin-top:12px" id="share">${ic("arrow")} Share link</button>
        </section>

        <section class="card">
          <div class="card-head"><h3>Connections</h3><a class="btn btn-ghost btn-sm" href="${CIRKLEID_URL}/account" target="_blank" rel="noopener">Manage ${ic("external", "ic-sm")}</a></div>
          <div class="list">
            ${row("shield", "CirkleID", esc(id.cirkleId), `<span class="badge badge-ok">${ic("check", "ic-sm")} Signed in</span>`)}
            ${row("chat", "Discord", esc(id.discordUsername || "Not linked"), id.discordLinked ? `<span class="badge badge-ok">Linked</span>` : `<span class="badge badge-warn">Missing</span>`)}
            ${row("cube", "Roblox", esc(id.robloxUsername || "Not linked"), id.robloxUsername ? `<span class="badge badge-ok">Linked</span>` : `<span class="badge">Optional</span>`)}
            ${row("mail", "Email", esc(id.email || "Not set"), "")}
          </div>
          <p class="hint" style="margin-top:12px">These come from your CirkleID. Change them there and they update here next time you sign in.</p>
        </section>

        <section class="card">
          <div class="card-head"><h3>Notifications</h3></div>
          ${[["dm", "Points and reward messages", "Direct messages on Discord when you earn or claim something."], ["tierDm", "Tier-up messages", "A message when you reach a new tier."], ["marketing", "News and offers", "Occasional updates from Cirkle."]].map(([k, t, d]) => `<label class="toggle-row"><span><b>${t}</b><span class="hint">${d}</span></span><span class="switch"><input type="checkbox" data-pref="${k}" ${a.prefs[k] ? "checked" : ""}><i></i></span></label>`).join("")}
        </section>

        <section class="card" style="grid-column:1/-1">
          <div class="card-head"><h3>Tiers</h3></div>
          <div class="tiers">${S.tiers.map((t) => `<div class="tier-c ${t.id === a.tier.id ? "on" : ""}"><b><span class="tier-dot tier-${t.id}"></span>${esc(t.name)}</b><small>${fmt(t.min)}+ lifetime points</small><small>${esc(t.perk)}</small></div>`).join("")}</div>
        </section>

        <section class="card" style="grid-column:1/-1">
          <div class="card-head"><h3>Your data</h3></div>
          <div class="row row-wrap">
            <button class="btn btn-ghost" id="export">${ic("download")} Download my data</button>
            <button class="btn btn-ghost" id="signall">${ic("logout")} Sign out everywhere</button>
            <button class="btn btn-danger" id="delete">${ic("trash")} Delete my account</button>
          </div>
          <p class="hint" style="margin-top:12px">Deleting removes your MyCirkle points and history. Your CirkleID stays as it is.</p>
        </section>
      </div>`;
    },
    after(m) {
      $$("[data-copy]", m).forEach((b) => b.addEventListener("click", () => copy(b.dataset.copy)));
      $("#ac-save", m).addEventListener("click", (e) => busy(e.currentTarget, async () => { const r = await api("/api/account/update", { method: "POST", body: { displayName: $("#ac-name").value } }); S.account = r.account; toast("Saved"); renderShell(); route(); }));
      $$("[data-pref]", m).forEach((i) => i.addEventListener("change", async () => { try { const r = await api("/api/account/update", { method: "POST", body: { prefs: { [i.dataset.pref]: i.checked } } }); S.account = r.account; toast("Updated"); } catch (e) { i.checked = !i.checked; toast(e.message, "err"); } }));
      $("#share", m).addEventListener("click", async () => {
        const url = `${location.origin}/signin/?ref=${encodeURIComponent(S.account.referralCode)}`;
        const text = `Join me on MyCirkle and we both get ${S.earn.referralBonus} points. Use my code ${S.account.referralCode}.`;
        if (navigator.share) { try { await navigator.share({ title: "MyCirkle", text, url }); } catch { /* cancelled */ } } else copy(`${text} ${url}`);
      });
      $("#export", m).addEventListener("click", (e) => busy(e.currentTarget, async () => {
        const d = await api("/api/account/export");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }));
        a.download = "mycirkle-my-data.json"; a.click(); URL.revokeObjectURL(a.href);
      }));
      $("#signall", m).addEventListener("click", async () => { if (await confirmBox({ title: "Sign out everywhere?", body: "Every device, including this one, will need to sign in again.", confirm: "Sign out" })) { await api("/api/auth/signout-everywhere", { method: "POST" }).catch(() => {}); signOut("/signin/"); } });
      $("#delete", m).addEventListener("click", () => {
        const d = modal(`<h2>Delete your account?</h2><p class="muted">This removes your points, badges and history for good. Type <b>DELETE</b> to confirm.</p><div class="field" style="margin-top:14px"><input class="input" id="del-in" placeholder="DELETE" autocomplete="off"></div><div class="actions"><button class="btn btn-ghost" data-close>Keep my account</button><button class="btn btn-danger" id="del-go">Delete</button></div>`);
        $("#del-go", d.el).addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/api/account/delete", { method: "POST", body: { confirm: $("#del-in", d.el).value.trim() } }); setToken(""); location.replace("/?deleted=1"); }));
      });
    }
  }
};

/* ------------------------------------------------------------------ extras */

function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div");
  box.className = "confetti";
  const colours = ["#6a56f5", "#9a8bff", "#ffb547", "#12a37f", "#f0eeff"];
  for (let i = 0; i < 46; i++) {
    const p = document.createElement("i");
    p.style.left = `${Math.random() * 100}%`;
    p.style.background = colours[i % colours.length];
    p.style.setProperty("--dx", `${(Math.random() - 0.5) * 220}px`);
    p.style.setProperty("--r", `${Math.random() * 720 - 360}deg`);
    p.style.animationDelay = `${Math.random() * 0.4}s`;
    box.append(p);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 2600);
}

boot();
