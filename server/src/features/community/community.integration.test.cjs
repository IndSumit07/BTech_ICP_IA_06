const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const http = require("node:http");
const { MongoMemoryServer } = require("mongodb-memory-server");
const mongoose = require("mongoose");
const express = require("express");
const { Server } = require("socket.io");
const { io: connect } = require("socket.io-client");

test("two clients share a queue, chat, skip history and stats through real transports", async (t) => {
  const { createFeature, roomFields } = await import("./index.js");
  const mongo = await MongoMemoryServer.create();
  t.after(() => mongo.stop());
  const db = await mongoose.createConnection(mongo.getUri()).asPromise();
  t.after(() => db.close());
  const Room = db.model(
    "TestRoom",
    new mongoose.Schema({
      code: String,
      settings: Object,
      currentItem: Object,
      playback: Object,
      ...roomFields,
    }),
  );
  await Room.create({
    code: "ROOM",
    settings: { whoCanAdd: "EVERYONE", skipThresholdPct: 60 },
    currentItem: { id: "old", trackId: "first", addedBy: "a" },
    playback: { version: 1 },
  });
  const app = express(),
    server = http.createServer(app),
    io = new Server(server);
  const active = ["a", "b"];
  let tail = Promise.resolve(),
    muted = false;
  const rooms = {
    read: (code) => Room.findOne({ code }),
    activeIds: () => active,
    requireMember: (draft, id) => {
      if (!draft || !active.includes(id))
        throw Object.assign(Error("Join first"), { status: 403 });
      return { userId: id, role: "LISTENER", muted };
    },
    mutate(code, fn) {
      const next = tail.then(async () => {
        const room = await rooms.read(code);
        const { value, effects } = await fn(room);
        await room.save();
        for (const effect of effects) await effect();
        return value;
      });
      tail = next.catch(() => {});
      return next;
    },
  };
  const ctx = {
    db,
    ports: { rooms, library: { getPlayable: async () => ({}) } },
  };
  const feature = createFeature(ctx);
  await feature.ready();
  ctx.ports.playback = {
    advance: async (draft, command, effects) => {
      const previousItem = draft.currentItem;
      draft.currentItem = feature.ports.takeNext(draft);
      draft.playback = {
        version: 2,
        trackId: draft.currentItem.trackId,
        isPlaying: true,
      };
      effects.push(() =>
        feature.ports.onPlaybackCommitted({
          code: "ROOM",
          current: draft.playback,
          previousItem,
          currentItem: draft.currentItem,
          reason: command.reason,
          at: Date.now(),
        }),
      );
    },
  };
  io.use((s, next) => {
    s.data = { roomCode: "ROOM", userId: s.handshake.auth.id };
    s.join("ROOM");
    next();
  });
  const router = express.Router();
  app.use(
    "/api/v1",
    (req, res, next) => {
      req.user = { id: "a" };
      next();
    },
    router,
  );
  feature.register({ io, router });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => io.close(resolve)));
  const url = "http://127.0.0.1:" + server.address().port;
  const [a, b] = await Promise.all(
    active.map(async (id) => {
      const s = connect(url, { auth: { id }, forceNew: true });
      t.after(() => s.close());
      await once(s, "connect");
      return s;
    }),
  );
  const send = (s, event, data) => s.timeout(5000).emitWithAck(event, data);
  const get = async (path) =>
    (await (await fetch(url + "/api/v1" + path)).json()).data;
  const additions = await Promise.all([
    send(a, "queue:add", { trackId: "one" }),
    send(b, "queue:add", { trackId: "two" }),
  ]);
  assert.ok(additions.every((r) => r.success));
  const items = (await rooms.read("ROOM")).queue;
  const observed = once(a, "queue:updated");
  await send(b, "queue:vote", { itemId: items[1].id });
  assert.equal((await observed)[0].items[0].id, items[1].id);
  assert.equal((await send(b, "queue:reorder", {})).success, false);
  muted = true;
  assert.equal(
    (await send(a, "chat:message", { text: "hello" })).success,
    false,
  );
  muted = false;
  const received = once(b, "chat:message");
  await send(a, "chat:message", { text: "hello" });
  assert.equal((await received)[0].text, "hello");
  assert.equal((await get("/rooms/ROOM/messages")).length, 1);
  const at = Date.now() - 61000;
  const change = {
    code: "ROOM",
    current: { version: 1, isPlaying: true, trackId: "first" },
    currentItem: { id: "old", trackId: "first", addedBy: "a" },
    at,
  };
  await feature.ports.onPresenceCommitted({
    code: "ROOM",
    activeUserIds: ["a", "a", "b"],
    at,
  });
  await feature.ports.onPlaybackCommitted(change);
  await feature.ports.onPlaybackCommitted(change);
  await send(a, "skip:vote", { currentItemId: "old" });
  await send(a, "skip:vote", { currentItemId: "old" });
  assert.equal((await rooms.read("ROOM")).playback.version, 1);
  assert.ok((await send(b, "skip:vote", { currentItemId: "old" })).success);
  const history = await get("/rooms/ROOM/history");
  assert.equal(history.total, 2);
  assert.equal(history.items.find((x) => x.itemId === "old").skipped, true);
  assert.equal(history.items[0].addedBy, items[1].addedBy);
  assert.equal((await get("/users/me/stats")).minutesListened, 1);
});
