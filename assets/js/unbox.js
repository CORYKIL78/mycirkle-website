// Reward redemption: confirm, unbox the present, scratch to reveal the code.
import { esc, fmt, ic, hydrateIcons, copy } from "./ui.js";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, reduced() ? Math.min(ms, 60) : ms));
const play = (el, frames, ms, opt = {}) => {
  const a = el.animate(frames, { duration: reduced() ? 1 : ms, fill: "forwards", easing: "ease-in-out", ...opt });
  return a.finished.catch(() => {});
};

/**
 * @param reward  { name, cost, icon, desc }
 * @param spend   async () => ({ code })   called when the person confirms for the second time
 * @param done    () => void               called when the overlay closes
 * @param party   () => void               confetti
 */
export function unbox({ reward, spend, done, party }) {
  const root = document.createElement("div");
  root.className = "ub";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `Redeem ${reward.name}`);
  document.body.append(root);
  document.body.style.overflow = "hidden";
  const close = () => { root.remove(); document.body.style.overflow = ""; document.removeEventListener("keydown", onKey); done?.(); };
  let spent = false;
  const onKey = (e) => { if (e.key === "Escape" && !spent) close(); };
  document.addEventListener("keydown", onKey);

  const rewardCard = (cls = "") => `<div class="ub-rcard ${cls}"><span class="ub-ric">${ic(reward.icon || "gift", "ic-lg")}</span><b>${esc(reward.name)}</b><small>${fmt(reward.cost)} points</small></div>`;

  // Step 1: show the reward and ask again.
  root.innerHTML = `<div class="ub-panel"><p class="ub-eyebrow">Ready to redeem?</p>${rewardCard("ub-still")}<p class="muted ub-note">${esc(reward.desc || "")}</p>
    <p class="muted ub-note">This spends ${fmt(reward.cost)} points.</p>
    <div class="ub-actions"><button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" data-go>Redeem</button></div></div>`;
  hydrateIcons(root);
  root.querySelector("[data-x]").onclick = close;
  root.querySelector("[data-go]").onclick = async (e) => {
    e.currentTarget.disabled = true;
    spent = true;
    const pending = spend().then((r) => ({ ok: true, r }), (err) => ({ ok: false, err }));
    await presentStage(pending);
  };

  async function presentStage(pending) {
    root.innerHTML = `<div class="ub-stage" id="ubs">
      <div class="ub-gift" id="ubg"><div class="ub-glow"></div>${rewardCard("ub-hidden")}
        <div class="ub-body"><i class="ub-rib"></i></div>
        <div class="ub-lid" id="ubl"><i class="ub-rib"></i><span class="ub-bow l"></span><span class="ub-bow r"></span></div></div>
      <p class="ub-hint" id="ubh" aria-live="polite"></p>
      <button class="btn btn-ghost btn-sm ub-skip" data-skip>Skip</button></div>`;
    hydrateIcons(root);
    let skipped = false;
    root.querySelector("[data-skip]").onclick = () => { skipped = true; };
    const stage = root.querySelector("#ubs"), gift = root.querySelector("#ubg"), lid = root.querySelector("#ubl"), card = gift.querySelector(".ub-rcard"), glow = gift.querySelector(".ub-glow");
    const step = async (fn) => { if (!skipped) await fn(); };

    const shake = (deg, ms, reps) => play(gift, Array.from({ length: reps * 2 + 1 }, (_, i) => ({ transform: `rotate(${i === 0 || i === reps * 2 ? 0 : i % 2 ? -deg : deg}deg)` })), ms, { easing: "linear" });
    await step(async () => { await wait(250); await shake(4, 520, 4); await wait(180); await shake(8, 560, 5); await wait(120); await shake(14, 600, 6); });
    await step(async () => {
      // lid pops off, the present zooms out a little
      card.style.opacity = "1";
      glow.style.opacity = "1";
      await Promise.all([
        play(lid, [{ transform: "translateY(0) rotate(0)", opacity: 1 }, { transform: "translateY(-150px) rotate(-24deg)", opacity: 0 }], 650, { easing: "cubic-bezier(.2,.8,.3,1)" }),
        play(gift, [{ transform: "scale(1)" }, { transform: "scale(.88)" }], 650)
      ]);
      // reward slides up out of the present, glowing
      await play(card, [{ transform: "translateY(0) scale(.7)", opacity: 0 }, { transform: "translateY(-120px) scale(1)", opacity: 1 }], 800, { easing: "cubic-bezier(.2,.8,.3,1)" });
    });
    if (skipped) { lid.style.opacity = "0"; card.style.opacity = "1"; card.style.transform = "translateY(-120px)"; }
    // the present disappears, the reward slides down to the middle and zooms in
    const body = gift.querySelector(".ub-body");
    await Promise.all([play(body, [{ opacity: 1 }, { opacity: 0 }], 350), play(glow, [{ opacity: 1 }, { opacity: 0 }], 350)]);
    await play(card, [{ transform: "translateY(-120px) scale(1)" }, { transform: "translateY(0) scale(1.35)" }], 650, { easing: "cubic-bezier(.3,.7,.2,1)" });
    root.querySelector(".ub-skip")?.remove();

    const res = await pending;
    if (!res.ok) {
      root.innerHTML = `<div class="ub-panel"><p class="ub-eyebrow">Could not redeem</p><p class="muted ub-note">${esc(res.err?.message || "Something went wrong. Your points were not spent.")}</p><div class="ub-actions"><button class="btn btn-primary" data-x>Close</button></div></div>`;
      root.querySelector("[data-x]").onclick = close;
      spent = false;
      return;
    }
    const hint = root.querySelector("#ubh");
    hint.textContent = "Click anywhere to continue";
    hint.classList.add("on");
    await new Promise((r) => root.addEventListener("click", r, { once: true }));
    scratchStage(res.r.code);
  }

  function scratchStage(code) {
    root.innerHTML = `<div class="ub-panel"><p class="ub-eyebrow" id="ubt">Scratch to reveal your code</p>${rewardCard("ub-still ub-small")}
      <div class="ub-scratch" id="ubsc"><div class="ub-code" id="ubcode">${esc(code)}</div><canvas id="ubcv"></canvas></div>
      <div class="ub-actions" id="uba"></div></div>`;
    hydrateIcons(root);
    const box = root.querySelector("#ubsc"), cv = root.querySelector("#ubcv");
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = box.clientWidth, H = box.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext("2d");
    g.scale(dpr, dpr);
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#aab3c4"); grad.addColorStop(.5, "#d8deea"); grad.addColorStop(1, "#98a2b6");
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(255,255,255,.28)";
    for (let i = 0; i < 160; i++) g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    g.fillStyle = "#566077"; g.font = "600 15px Inter, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("Scratch here", W / 2, H / 2);

    let down = false, last = null, travelled = 0, strokes = 0, finished = false;
    const scratch = (x, y) => {
      g.globalCompositeOperation = "destination-out";
      g.lineWidth = 34; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(x, y); g.stroke();
    };
    const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener("pointerdown", (e) => { if (finished) return; down = true; travelled = 0; last = pt(e); cv.setPointerCapture(e.pointerId); scratch(last.x, last.y); });
    cv.addEventListener("pointermove", (e) => {
      if (!down || finished) return;
      const p = pt(e);
      travelled += Math.hypot(p.x - last.x, p.y - last.y);
      scratch(p.x, p.y); last = p;
    });
    const end = () => {
      if (!down) return;
      down = false;
      if (travelled > 40) strokes++;
      if (strokes >= 3) finish();
    };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);

    async function finish() {
      finished = true;
      await play(cv, [{ opacity: 1 }, { opacity: 0 }], 450);
      cv.remove();
      root.querySelector("#ubt").textContent = "Congratulations!";
      root.querySelector("#ubt").classList.add("ub-win");
      party?.();
      root.querySelector("#uba").innerHTML = `<button class="btn btn-ghost" data-copy>${ic("copy", "ic-sm")} Copy code</button><button class="btn btn-primary" data-done>Done</button>`;
      hydrateIcons(root);
      root.insertAdjacentHTML("beforeend", "");
      root.querySelector("#ubsc").insertAdjacentHTML("afterend", `<p class="muted ub-note">Show this code to staff in Discord to collect your reward. You can find it again under Your claims.</p>`);
      root.querySelector("[data-copy]").onclick = () => copy(code);
      root.querySelector("[data-done]").onclick = close;
    }
  }
}
