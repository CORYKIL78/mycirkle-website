import { clean, int, HttpError } from "../lib/http.js";

export const TIERS = [
  { id: "bronze", name: "Bronze", min: 0, mult: 1, perk: "Earn points on every check-in and activity." },
  { id: "silver", name: "Silver", min: 500, mult: 1.05, perk: "5% more points on everything you earn." },
  { id: "gold", name: "Gold", min: 1000, mult: 1.1, perk: "10% more points and first look at new rewards." },
  { id: "platinum", name: "Platinum", min: 2000, mult: 1.15, perk: "15% more points and a bigger streak bonus." },
  { id: "diamond", name: "Diamond", min: 4000, mult: 1.25, perk: "25% more points, the top of the board." }
];

export const tierFor = (lifetime) => [...TIERS].reverse().find((t) => lifetime >= t.min) || TIERS[0];
export const nextTierFor = (lifetime) => TIERS.find((t) => t.min > lifetime) || null;

export const DEFAULT_REWARDS = [
  { id: "20-off-product", name: "20% off a product", desc: "Twenty per cent off a product of your choice.", cost: 500, icon: "tag", active: true, perUserLimit: 0, minTier: "bronze", stock: null },
  { id: "40-off-commission", name: "40% off a commission", desc: "Forty per cent off your next commission.", cost: 750, icon: "sparkle", active: true, perUserLimit: 0, minTier: "bronze", stock: null },
  { id: "free-product", name: "A free product", desc: "Pick any product from the catalogue, on us.", cost: 2000, icon: "gift", active: true, perUserLimit: 0, minTier: "silver", stock: null }
];

/** Awards that managers can hand out. Three are featured each day and they rotate without repeats. */
export const DEFAULT_AWARDS = [
  ["community-helper", "Community Helper", "Helped another member get unstuck.", 15, "heart"],
  ["bug-spotter", "Bug Spotter", "Found and reported a real bug.", 25, "target"],
  ["idea-spark", "Idea Spark", "Shared an idea the team can build on.", 20, "sparkle"],
  ["early-bird", "Early Bird", "First to join in on something new.", 10, "sun"],
  ["night-owl", "Night Owl", "Kept the community going late.", 10, "moon"],
  ["streak-keeper", "Streak Keeper", "Showed up again and again.", 15, "flame"],
  ["review-writer", "Review Writer", "Left a thoughtful review.", 20, "chat"],
  ["creator-spotlight", "Creator Spotlight", "Shared something you built in Roblox.", 30, "cube"],
  ["top-contributor", "Top Contributor", "Went above and beyond today.", 25, "trophy"],
  ["welcome-wagon", "Welcome Wagon", "Made a new member feel at home.", 10, "users"],
  ["feedback-champion", "Feedback Champion", "Gave clear, useful feedback.", 20, "megaphone"],
  ["event-regular", "Event Regular", "Joined a community event.", 15, "calendar"],
  ["mentor", "Mentor", "Taught someone something new.", 25, "star"],
  ["showcase", "Showcase", "Posted work worth celebrating.", 20, "award"],
  ["referral-hero", "Referral Hero", "Brought a friend into MyCirkle.", 30, "link"],
  ["game-tester", "Game Tester", "Tested a build and reported back.", 25, "bolt"],
  ["kind-words", "Kind Words", "Left the place better than you found it.", 10, "heart"],
  ["beta-pioneer", "Beta Pioneer", "Tried something before everyone else.", 35, "crown"],
  ["support-star", "Support Star", "Answered a question in support.", 25, "shield"],
  ["docs-contributor", "Docs Contributor", "Helped improve the guides.", 20, "list"],
  ["quality-eye", "Quality Eye", "Spotted the small details.", 15, "eye"],
  ["team-player", "Team Player", "Pulled together on a group effort.", 20, "users"],
  ["fresh-face", "Fresh Face", "Made a great first impression.", 10, "pin"],
  ["loyal-legend", "Loyal Legend", "A long-time member who keeps giving back.", 30, "crown"]
].map(([id, name, desc, points, icon]) => ({ id, name, desc, points, icon, builtin: true }));

export const DEFAULT_CONFIG = {
  earn: {
    checkinBase: 2,
    streak7Bonus: 25,
    streak30Bonus: 100,
    welcomeBonus: 25,
    robloxLinkBonus: 10,
    referralBonus: 75,
    msgThreshold: 5,
    msgPoints: 2,
    msgDailyCap: 20
  },
  awards: { perDay: 3, custom: [], disabled: [] },
  rewards: null,
  event: null,
  announcement: null,
  bot: {
    power: true,
    status: "MyCirkle Loyalty",
    activityType: 3,
    rotation: false,
    rotateSeconds: 60,
    statusList: ["Watching MyCirkle loyalty", "Counting your points", "Rewarding the community"],
    messageChannels: []
  },
  managers: [],
  maintenance: false
};

const clone = (x) => JSON.parse(JSON.stringify(x));

export async function loadConfig(env) {
  let stored = null;
  try { stored = await env.BOT_CONFIG_KV?.get("cfg", { type: "json", cacheTtl: 30 }); } catch { stored = null; }
  const cfg = clone(DEFAULT_CONFIG);
  if (stored) {
    for (const k of Object.keys(stored)) {
      if (cfg[k] && typeof cfg[k] === "object" && !Array.isArray(cfg[k]) && stored[k] && typeof stored[k] === "object") cfg[k] = { ...cfg[k], ...stored[k] };
      else if (stored[k] !== undefined) cfg[k] = stored[k];
    }
  }
  if (!Array.isArray(cfg.rewards) || !cfg.rewards.length) cfg.rewards = clone(DEFAULT_REWARDS);
  if (cfg.event && Date.parse(cfg.event.end) < Date.now()) cfg.event = null;
  return cfg;
}

export async function saveConfig(env, cfg) {
  if (!env.BOT_CONFIG_KV) throw new HttpError(500, "BOT_CONFIG_KV is not bound.");
  await env.BOT_CONFIG_KV.put("cfg", JSON.stringify(cfg));
}

export const activeEvent = (cfg) => (cfg.event && Date.parse(cfg.event.start) <= Date.now() && Date.parse(cfg.event.end) > Date.now() ? cfg.event : null);

export function awardPool(cfg) {
  const off = new Set(cfg.awards.disabled || []);
  const all = [...DEFAULT_AWARDS, ...(cfg.awards.custom || [])];
  const seen = new Set();
  return all.filter((a) => !off.has(a.id) && !seen.has(a.id) && seen.add(a.id));
}

export function sanitiseAward(a) {
  const name = clean(a?.name, 40);
  if (!name) throw new HttpError(400, "An award needs a name.");
  const id = clean(a?.id, 40) || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || `award-${Date.now()}`;
  return { id, name, desc: clean(a?.desc, 120), points: int(a?.points, 1, 500, 10), icon: clean(a?.icon, 20) || "award" };
}

export function sanitiseReward(r) {
  const name = clean(r?.name, 50);
  if (!name) throw new HttpError(400, "A reward needs a name.");
  const id = clean(r?.id, 40) || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || `reward-${Date.now()}`;
  const stock = r?.stock === null || r?.stock === "" || r?.stock === undefined ? null : int(r.stock, 0, 100000, 0);
  return {
    id, name, desc: clean(r?.desc, 140), cost: int(r?.cost, 1, 1000000, 100), icon: clean(r?.icon, 20) || "gift",
    active: r?.active !== false, perUserLimit: int(r?.perUserLimit, 0, 100, 0),
    minTier: TIERS.some((t) => t.id === r?.minTier) ? r.minTier : "bronze", stock
  };
}
