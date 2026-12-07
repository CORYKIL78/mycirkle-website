import { CIRKLEID_URL, CLIENT_ID } from "./config.js";
import { api, setToken } from "./api.js";

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));

/** Sends the visitor to CirkleID. PKCE means a stolen code is useless without the verifier kept in this tab. */
export async function beginSignIn(next = "/app/") {
  const verifier = rand(48);
  const challenge = b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = rand(24);
  sessionStorage.setItem("mc_pkce", JSON.stringify({ verifier, state, next, at: Date.now() }));
  const url = new URL(`${CIRKLEID_URL}/api/oauth/authorize`);
  url.search = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: `${location.origin}/callback/`, state, scope: "openid profile",
    code_challenge: challenge, code_challenge_method: "S256"
  }).toString();
  location.assign(url.toString());
}

export async function finishSignIn() {
  const q = new URLSearchParams(location.search);
  if (q.get("error")) throw new Error("CirkleID did not complete the sign-in.");
  const saved = JSON.parse(sessionStorage.getItem("mc_pkce") || "null");
  sessionStorage.removeItem("mc_pkce");
  if (!saved || Date.now() - saved.at > 15 * 60_000) throw new Error("That sign-in took too long or was opened in another tab. Please start again.");
  if (!q.get("code") || q.get("state") !== saved.state) throw new Error("The sign-in could not be verified. Please start again.");
  const out = await api("/api/auth/callback", { method: "POST", auth: false, body: { code: q.get("code"), code_verifier: saved.verifier, redirect_uri: `${location.origin}/callback/` } });
  setToken(out.token);
  return { ...out, next: saved.next };
}

export function signOut(to = "/") { setToken(""); location.assign(to); }
