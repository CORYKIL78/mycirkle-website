import { awardPool } from "./config.js";
import { seededRng, shuffle } from "../lib/crypto.js";
import { dayKey } from "../lib/time.js";

/**
 * Daily rotating awards.
 *
 * State lives in one small KV document: today's picks, a "bag" of awards not yet used in this cycle,
 * and a short history. Each day we draw from the bag, so nothing repeats until every award has been
 * featured once, and a refill never includes anything from the day before. Drawing is seeded by the
 * date, so every request on the same day agrees, and the result is written once per day.
 */
const KEY = "awards:state";

export function drawNext(state, pool, perDay, today, forceSeed = "") {
  const ids = pool.map((a) => a.id);
  const take = Math.min(perDay, ids.length);
  const yesterday = new Set(state?.ids || []);
  const rng = seededRng(`${today}:${forceSeed}:${(state?.n || 0) + 1}`);

  let bag = (state?.bag || []).filter((id) => ids.includes(id));
  let picks = [];
  const pickFrom = (list) => {
    const choice = shuffle(list.filter((id) => !yesterday.has(id) && !picks.includes(id)), rng);
    while (picks.length < take && choice.length) picks.push(choice.shift());
  };
  pickFrom(bag);
  if (picks.length < take) {
    const fresh = ids.filter((id) => !picks.includes(id));
    bag = fresh;
    pickFrom(fresh);
  }
  if (picks.length < take) picks = shuffle(ids, rng).slice(0, take);
  bag = bag.filter((id) => !picks.includes(id));
  const history = [{ day: state?.day, ids: state?.ids || [] }, ...(state?.history || [])].filter((h) => h.day).slice(0, 14);
  return { day: today, ids: picks, bag, history, n: (state?.n || 0) + 1 };
}

export async function getTodaysAwards(env, cfg, { reroll = false } = {}) {
  const today = dayKey();
  const pool = awardPool(cfg);
  let state = null;
  try { state = await env.BOT_CONFIG_KV?.get(KEY, { type: "json" }); } catch { state = null; }

  const valid = state && state.day === today && state.ids.every((id) => pool.some((a) => a.id === id));
  if (!reroll && valid) return present(state, pool);

  // On a reroll, today's current picks count as "yesterday" so the new set differs from them.
  const base = reroll && state?.day === today ? { ...state } : state;
  const next = drawNext(base, pool, cfg.awards.perDay || 3, today, reroll ? `r${Date.now()}` : "");
  if (reroll && state?.day === today) next.history = state.history || [];
  try { await env.BOT_CONFIG_KV?.put(KEY, JSON.stringify(next)); } catch { /* the draw is deterministic, so a failed write is harmless */ }
  return present(next, pool);
}

function present(state, pool) {
  const byId = new Map(pool.map((a) => [a.id, a]));
  return {
    day: state.day,
    awards: state.ids.map((id) => byId.get(id)).filter(Boolean),
    recent: (state.history || []).slice(0, 7).map((h) => ({ day: h.day, awards: (h.ids || []).map((id) => byId.get(id)?.name).filter(Boolean) }))
  };
}
