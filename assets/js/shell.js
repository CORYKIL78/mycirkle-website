import { ic, esc, hydrateIcons, logoMark, toggleTheme, isDark } from "./ui.js";
import { SUPPORT_EMAIL } from "./config.js";

/** The CirkleID-style split sign-in layout, shared by member sign-in, manager sign-in and the return page. */
export function mountAuthShell(root, { variant = "member", title, text, points = [], card }) {
  const manager = variant === "manager";
  root.innerHTML = `
  <main class="auth ${manager ? "auth-manager" : ""}" id="auth">
    <aside class="auth-left" aria-hidden="false">
      <div class="auth-brand">${logoMark(34, true)}<span><i>My</i>Cirkle${manager ? " Manager" : ""}</span></div>
      <div class="auth-pitch">
        <h1>${esc(title)}</h1>
        <p>${esc(text)}</p>
        ${points.length ? `<ul class="auth-points">${points.map(([i, t]) => `<li>${ic(i)}<span>${esc(t)}</span></li>`).join("")}</ul>` : ""}
      </div>
      <div class="auth-left-foot"><a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a><span>© ${new Date().getFullYear()} Cirkle Development Group</span></div>
    </aside>
    <section class="auth-right">
      <button class="btn btn-ghost btn-icon theme-fab" id="themeBtn" aria-label="Switch theme">${ic(isDark() ? "sun" : "moon")}</button>
      <span class="orb o1"></span><span class="orb o2"></span><span class="orb o3"></span>
      <div class="auth-stage">
        <section class="auth-card">
          <div class="auth-tile">${logoMark(30, manager)}</div>
          <div class="auth-form" id="authForm">${card}</div>
        </section>
        <footer class="auth-foot">
          <span class="protect">${ic("shield", "ic-sm")} Protected by CirkleID</span>
          <span><a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> · © ${new Date().getFullYear()} Cirkle Development Group</span>
        </footer>
      </div>
      <div class="auth-loader" aria-live="polite">${logoMark(84, manager).replace('class="cdmark"', 'class="cdmark ring"')}<p id="loaderText">Signing you in</p></div>
    </section>
  </main>`;
  hydrateIcons(root);
  root.querySelector("#themeBtn").addEventListener("click", (e) => { const d = toggleTheme() === "dark"; e.currentTarget.innerHTML = ic(d ? "sun" : "moon"); hydrateIcons(e.currentTarget); });
  return {
    form: root.querySelector("#authForm"),
    loading(on, text) { root.querySelector("#auth").classList.toggle("is-loading", on); if (text) root.querySelector("#loaderText").textContent = text; }
  };
}
