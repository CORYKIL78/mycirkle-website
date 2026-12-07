// One source of truth for slash commands. The Worker answers them, and bot/register-commands.js
// publishes this same list to Discord.
const STR = 3, INT = 4, USER = 6, SUB = 1;
const opt = (type, name, description, extra = {}) => ({ type, name, description, ...extra });

export const COMMANDS = [
  { name: "balance", description: "See your MyCirkle points", options: [opt(USER, "user", "Look at another member")] },
  { name: "card", description: "Show your MyCirkle loyalty card" },
  { name: "daily", description: "Check in for today's points and keep your streak" },
  { name: "streak", description: "See your check-in streak and freezes" },
  { name: "awards", description: "See today's featured awards" },
  { name: "rewards", description: "Browse what your points can buy" },
  { name: "redeem", description: "Spend points on a reward", options: [opt(STR, "reward", "Reward to redeem", { required: true, autocomplete: true })] },
  { name: "leaderboard", description: "See the top MyCirkle members", options: [opt(STR, "period", "Which board", { choices: [{ name: "This week", value: "week" }, { name: "All time", value: "all" }] })] },
  { name: "history", description: "Your latest points activity" },
  { name: "profile", description: "View a MyCirkle profile", options: [opt(USER, "user", "Member to view")] },
  { name: "link", description: "How to join MyCirkle" },
  { name: "help", description: "Everything MyCirkle can do" },

  { name: "givepoints", description: "[Staff] Give points to a member", options: [opt(USER, "user", "Member", { required: true }), opt(INT, "points", "How many", { required: true, min_value: 1, max_value: 100000 }), opt(STR, "reason", "Why", { required: true, max_length: 100 })] },
  { name: "deductpoints", description: "[Staff] Remove points from a member", options: [opt(USER, "user", "Member", { required: true }), opt(INT, "points", "How many", { required: true, min_value: 1, max_value: 100000 }), opt(STR, "reason", "Why", { required: true, max_length: 100 })] },
  { name: "award", description: "[Staff] Give a member one of today's awards", options: [opt(USER, "user", "Member", { required: true }), opt(STR, "award", "Today's award", { required: true, autocomplete: true })] },
  { name: "process", description: "[Staff] Mark a reward code as handed over", options: [opt(STR, "code", "Reward code, e.g. MC-AB12-CD34", { required: true }), opt(STR, "note", "Optional note for the member", { max_length: 140 })] },
  { name: "event", description: "[Staff] Start or stop a bonus points event", options: [
    opt(SUB, "start", "Start an event", { options: [opt(STR, "name", "Event name", { required: true, max_length: 40 }), opt(10, "multiplier", "Points multiplier, e.g. 2", { required: true, min_value: 1.1, max_value: 5 }), opt(INT, "hours", "How long", { required: true, min_value: 1, max_value: 720 })] }),
    opt(SUB, "stop", "End the current event")
  ] },
  { name: "announce", description: "[Staff] Set or clear the banner on the member dashboard", options: [opt(STR, "text", "Message (leave empty to clear)", { max_length: 220 })] },
  { name: "member", description: "[Staff] Look up or suspend a member", options: [
    opt(SUB, "lookup", "Look up a member", { options: [opt(USER, "user", "Member", { required: true })] }),
    opt(SUB, "suspend", "Suspend a member", { options: [opt(USER, "user", "Member", { required: true }), opt(STR, "reason", "Why", { required: true, max_length: 100 })] }),
    opt(SUB, "unsuspend", "Reinstate a member", { options: [opt(USER, "user", "Member", { required: true })] })
  ] }
];
