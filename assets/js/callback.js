import { mountAuthShell } from "./shell.js";
import { finishSignIn } from "./auth.js";
import { ic, esc, hydrateIcons, initTheme } from "./ui.js";

initTheme();
const shell = mountAuthShell(document.getElementById("root"), {
  title: "Nearly there.",
  text: "We are checking your CirkleID and opening your account.",
  card: `<h2>Signing you in</h2><p>One moment.</p>`
});
shell.loading(true, "Signing you in");

try {
  const out = await finishSignIn();
  let to = out.next || "/app/";
  if (to.startsWith("/manager/") && !out.isManager) to = "/manager/";
  location.replace(to);
} catch (e) {
  shell.loading(false);
  shell.form.innerHTML = `
    <h2>That did not work</h2>
    <div class="auth-alert">${ic("alert")}<span>${esc(e.message || "Something went wrong.")}</span></div>
    <a class="btn btn-primary btn-block" href="/signin/">Try again</a>`;
  hydrateIcons(shell.form);
}
