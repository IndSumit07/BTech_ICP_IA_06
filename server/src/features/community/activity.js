// Events arrive in room commit order. Charge the interval preceding each change.
export function listeningStats(events, userId, now = Date.now()) {
  const rooms = new Map();
  const totals = new Map();
  const joined = new Set();
  function accrue(state, until) {
    if (state.present && state.track) {
      const elapsed = Math.max(0, until - state.at);
      totals.set(state.track, (totals.get(state.track) || 0) + elapsed);
    }
    state.at = until;
  }
  for (const event of events) {
    const state = rooms.get(event.code) || { at: event.at };
    accrue(state, event.at);
    if (event.kind === "presence") {
      state.present = event.active.includes(userId);
      if (state.present) joined.add(event.code);
    } else {
      state.track = event.playing ? event.trackId : null;
    }
    rooms.set(event.code, state);
  }
  for (const state of rooms.values()) accrue(state, now);
  const topTracks = Array.from(totals, ([trackId, ms]) => ({ trackId, ms }))
    .filter((track) => track.ms > 0)
    .sort((a, b) => b.ms - a.ms || a.trackId.localeCompare(b.trackId));
  return {
    roomsJoined: joined.size,
    minutesListened: Math.floor(
      topTracks.reduce((sum, t) => sum + t.ms, 0) / 60000,
    ),
    topTracks: topTracks.slice(0, 10),
  };
}

export function activityStore(db) {
  const Schema = db.base.Schema;
  const model = (name, fields, indexes = []) => {
    if (db.models[name]) return db.models[name];
    const schema = new Schema(fields, { versionKey: false });
    for (const [keys, options] of indexes) schema.index(keys, options);
    return db.model(name, schema);
  };
  const Event = model(
    "CommunityEvent",
    {
      code: String,
      key: String,
      at: Number,
      kind: String,
      active: [String],
      trackId: String,
      playing: Boolean,
    },
    [
      [{ code: 1, key: 1 }, { unique: true }],
      [{ active: 1 }, {}],
    ],
  );
  const History = model(
    "CommunityHistory",
    {
      code: String,
      itemId: String,
      trackId: String,
      addedBy: String,
      startedAt: Number,
      skipped: Boolean,
    },
    [
      [{ code: 1, itemId: 1 }, { unique: true }],
      [{ code: 1, startedAt: -1 }, {}],
    ],
  );
  const Message = model(
    "CommunityMessage",
    {
      code: String,
      userId: String,
      text: String,
      at: { type: Date, expires: 604800 },
    },
    [[{ code: 1, at: -1 }, {}]],
  );
  async function record(code, key, data) {
    await Event.updateOne(
      { code, key },
      { $setOnInsert: data },
      { upsert: true },
    );
  }
  return {
    ready: () => Promise.all([Event.init(), History.init(), Message.init()]),
    async onPresenceCommitted({ code, activeUserIds, at }) {
      const active = [...new Set(activeUserIds.map(String))].sort();
      await record(code, JSON.stringify(["presence", at, active]), {
        at,
        kind: "presence",
        active,
      });
    },
    async onPlaybackCommitted({
      code,
      current,
      previousItem,
      currentItem,
      reason,
      at,
    }) {
      await record(code, "play:" + current.version, {
        at,
        kind: "playback",
        trackId: current.trackId,
        playing: current.isPlaying,
      });
      if (previousItem?.id === currentItem?.id) return;
      if (previousItem && ["SKIP", "VOTE_SKIP"].includes(reason))
        await History.updateOne(
          { code, itemId: previousItem.id },
          { $set: { skipped: true } },
        );
      if (currentItem)
        await History.updateOne(
          { code, itemId: currentItem.id },
          {
            $setOnInsert: {
              trackId: currentItem.trackId,
              addedBy: currentItem.addedBy,
              startedAt: at,
              skipped: false,
            },
          },
          { upsert: true },
        );
    },
    async stats(userId) {
      const codes = await Event.distinct("code", { active: userId });
      return listeningStats(
        await Event.find({ code: { $in: codes } })
          .sort({ at: 1, _id: 1 })
          .lean(),
        userId,
      );
    },
    async history(code, page, limit) {
      const [items, total] = await Promise.all([
        History.find({ code })
          .sort({ startedAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        History.countDocuments({ code }),
      ]);
      return {
        items,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      };
    },
    async message(code, userId, text, at) {
      const saved = await Message.create({ code, userId, text, at });
      return { id: String(saved._id), userId, text, at };
    },
    async messages(code) {
      const rows = await Message.find({
        code,
        at: { $gt: new Date(Date.now() - 604800000) },
      })
        .sort({ at: -1, _id: -1 })
        .limit(50)
        .lean();
      return rows
        .reverse()
        .map((m) => ({
          id: String(m._id),
          userId: m.userId,
          text: m.text,
          at: +m.at,
        }));
    },
  };
}
