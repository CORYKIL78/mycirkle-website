import { icon, hydrateIcons } from "./icons.js";

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const fmt = (n) => Number(n || 0).toLocaleString("en-GB");
export const ic = icon;
export { hydrateIcons };

export const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join("").toUpperCase() || "?";
export const avatar = (name, url, cls = "") => `<span class="avatar ${cls}">${url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}${url ? "" : esc(initials(name))}</span>`;

export function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
export const dateLong = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/* theme */
export function initTheme() {
  const saved = (() => { try { return localStorage.getItem("mc_theme"); } catch { return null; } })();
  if (saved) document.documentElement.dataset.theme = saved;
}
export function toggleTheme() {
  const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  const next = dark ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("mc_theme", next); } catch { /* private mode */ }
  return next;
}
export const isDark = () => (document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);

/* toasts */
export function toast(message, kind = "ok") {
  let box = $(".toasts");
  if (!box) { box = document.createElement("div"); box.className = "toasts"; box.setAttribute("aria-live", "polite"); document.body.append(box); }
  const t = document.createElement("div");
  t.className = `toast ${kind === "err" ? "err" : "ok"}`;
  t.innerHTML = `${icon(kind === "err" ? "alert" : "check")}<span>${esc(message)}</span>`;
  box.append(t);
  setTimeout(() => { t.style.transition = "opacity .3s, transform .3s"; t.style.opacity = "0"; t.style.transform = "translateY(8px)"; setTimeout(() => t.remove(), 320); }, 3600);
}

/* modal and drawer */
function layer(content, cls, wrapCls = "") {
  const scrim = document.createElement("div");
  scrim.className = `scrim ${wrapCls}`;
  scrim.innerHTML = `<div class="${cls}" role="dialog" aria-modal="true">${content}</div>`;
  const close = () => { scrim.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => e.key === "Escape" && close();
  scrim.addEventListener("mousedown", (e) => e.target === scrim && close());
  document.addEventListener("keydown", onKey);
  document.body.append(scrim);
  hydrateIcons(scrim);
  scrim.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
  scrim.querySelector("input, textarea, select")?.focus();
  return { el: scrim.firstElementChild, close };
}
export const modal = (html) => layer(html, "modal");
export const drawer = (html) => layer(html, "drawer", "drawer-wrap");

export function confirmBox({ title, body, confirm = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    const m = modal(`<h2>${esc(title)}</h2><p class="muted">${esc(body)}</p><div class="actions"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-ok>${esc(confirm)}</button></div>`);
    m.el.querySelector("[data-ok]").addEventListener("click", () => { m.close(); resolve(true); });
    m.el.parentElement.addEventListener("click", (e) => e.target.closest("[data-close]") && resolve(false));
  });
}

/** Run an async action on a button with a busy state and a friendly error toast. */
export async function busy(btn, fn) {
  const label = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spin"></span>`; }
  try { return await fn(); }
  catch (e) { toast(e.message || "Something went wrong.", "err"); return undefined; }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = label; hydrateIcons(btn); } }
}

export function countUp(el, to, ms = 900) {
  if (!el) return;
  const from = Number(el.dataset.from || 0);
  const start = performance.now();
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) { el.textContent = fmt(to); el.dataset.from = to; return; }
  const step = (t) => {
    const p = Math.min(1, (t - start) / ms);
    el.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step); else el.dataset.from = to;
  };
  requestAnimationFrame(step);
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch { toast("Copy failed. Select it and copy by hand.", "err"); }
}

/** A deterministic card code, drawn from the card number. Decorative, like the stripe on a physical card. */
export function cardCode(number) {
  let h = 2166136261;
  const bars = [];
  const s = String(number);
  for (let i = 0; i < 34; i++) {
    h = Math.imul(h ^ s.charCodeAt(i % s.length) ^ i, 16777619) >>> 0;
    bars.push(1 + (h % 3));
  }
  let x = 0;
  const rects = bars.map((w, i) => { const r = i % 2 === 0 ? `<rect x="${x}" y="0" width="${w}" height="30" rx=".6"/>` : ""; x += w + 1.6; return r; }).join("");
  return `<svg viewBox="0 0 ${Math.ceil(x)} 30" preserveAspectRatio="none" class="cardcode" aria-hidden="true" fill="currentColor">${rects}</svg>`;
}

export const logoMark = (size = 30, dark = false) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M36.99 16.5A15 15 0 1 1 21.4 9.23" stroke="${dark ? "#b8adff" : "url(#mcg)"}" stroke-width="5.5" stroke-linecap="round"/><circle cx="30.4" cy="10.4" r="3.9" fill="#FFB547"/><defs><linearGradient id="mcg" x1="8" y1="40" x2="40" y2="8" gradientUnits="userSpaceOnUse"><stop stop-color="#5B47F0"/><stop offset="1" stop-color="#9A8BFF"/></linearGradient></defs></svg>`;

export const wordmark = (dark = false) => `<span class="wordmark">${logoMark(30, dark)}<span><i>My</i>Cirkle</span></span>`;
