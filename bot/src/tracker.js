/**
 * Counts messages for MyCirkle members only, then sends the totals to the Worker in small batches.
 * Anyone who is not a member is dropped before anything is stored. The bot never reads message text.
 */
export function createTracker({ api, log }) {
  let members = new Set();
  let channels = new Set();
  let cooldownMs = 20_000;
  const lastCounted = new Map(); // userId -> time of last counted message
  let pending = new Map();       // userId -> messages waiting to be sent
  const MAX_PENDING = 5000;

  return {
    configure({ memberIds, messageChannels }) {
      if (Array.isArray(memberIds)) members = new Set(memberIds);
      if (Array.isArray(messageChannels)) channels = new Set(messageChannels);
    },
    get size() { return members.size; },
    onMessage(msg) {
      if (!msg?.author || msg.author.bot || !msg.guild_id) return;
      if (!channels.has(msg.channel_id)) return;
      const id = msg.author.id;
      if (!members.has(id)) return;
      const now = Date.now();
      if (now - (lastCounted.get(id) || 0) < cooldownMs) return;
      lastCounted.set(id, now);
      if (pending.size < MAX_PENDING || pending.has(id)) pending.set(id, (pending.get(id) || 0) + 1);
    },
    async flush() {
      if (!pending.size) return;
      const entries = [...pending.entries()];
      pending = new Map();
      for (let i = 0; i < entries.length; i += 20) {
        const batch = entries.slice(i, i + 20);
        const res = await api.safe(() => api.activity(batch.map(([discordId, messages]) => ({ discordId, messages }))), "send activity");
        if (!res) for (const [id, n] of batch) pending.set(id, (pending.get(id) || 0) + n); // try again next time
        else if (Object.keys(res.awarded || {}).length) log.info(`paid ${Object.keys(res.awarded).length} member(s)`);
      }
      const now = Date.now();
      for (const [id, t] of lastCounted) if (now - t > 600_000) lastCounted.delete(id);
    },
    stats: () => ({ members: members.size, channels: channels.size, pending: pending.size })
  };
}
