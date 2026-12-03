import { editQueue, queueFields, queueView, reject } from "./queue.js";
import { reconcile, skipFields, takeNext } from "./skip.js";
import { activityStore } from "./activity.js";

export const roomFields = { ...queueFields, ...skipFields };
const queueEvents = [
  "queue:add",
  "queue:vote",
  "queue:remove",
  "queue:reorder",
];
const reactions = new Set(["🎵", "🔥", "❤️", "👏", "🎉", "💚"]);
export function createFeature(ctx) {
  const store = activityStore(ctx.db);
  let io;
  const publish = (code, event, data) => io.to(code).emit(event, data);
  const ports = {
    queueView,
    takeNext,
    onPlaybackCommitted: store.onPlaybackCommitted,
    onPresenceCommitted: store.onPresenceCommitted,
    reconcileSkip: (draft, effects) =>
      reconcile(draft, effects, ctx.ports, publish),
  };
  function register({ router, io: socketServer }) {
    io = socketServer;
    function get(path, handler) {
      router.get(path, async (req, res, next) => {
        try {
          if (!req.user?.id)
            return res
              .status(401)
              .json({
                success: false,
                error: { code: "UNAUTHENTICATED", message: "Sign in first" },
              });
          const userId = String(req.user.id);
          if (req.params.code)
            await ctx.ports.rooms.requireMember(
              await ctx.ports.rooms.read(req.params.code),
              userId,
            );
          res.json({ success: true, data: await handler(req, userId) });
        } catch (error) {
          next(error);
        }
      });
    }
    get("/users/me/stats", (_, id) => store.stats(id));
    get("/rooms/:code/messages", (req) => store.messages(req.params.code));
    get("/rooms/:code/history", (req) => {
      const page = Number(req.query.page ?? 1),
        limit = Number(req.query.limit ?? 20);
      if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 100
      )
        reject(400, "Invalid page or limit");
      return store.history(req.params.code, page, limit);
    });
    io.on("connection", (socket) => {
      const windows = new Map();
      for (const event of [
        ...queueEvents,
        "skip:vote",
        "chat:message",
        "reaction",
      ]) {
        socket.on(event, async (payload, ack) => {
          const reply = typeof ack === "function" ? ack : () => {};
          try {
            const { userId, roomCode } = socket.data;
            if (!userId || !roomCode) reject(403, "Join the room first");
            if (
              !payload ||
              typeof payload !== "object" ||
              Array.isArray(payload)
            )
              reject(400, "Object required");
            const result = await ctx.ports.rooms.mutate(
              roomCode,
              async (draft) => {
                const member = await ctx.ports.rooms.requireMember(
                  draft,
                  String(userId),
                );
                const effects = [];
                let value;
                if (queueEvents.includes(event)) {
                  value = await editQueue(
                    draft,
                    member,
                    event,
                    payload,
                    ctx.ports.library,
                  );
                  effects.push(() => publish(roomCode, "queue:updated", value));
                } else if (event === "skip:vote") {
                  value = await reconcile(draft, effects, ctx.ports, publish, {
                    userId: String(userId),
                    currentItemId: payload.currentItemId,
                  });
                } else {
                  if (member.muted || member.isMuted)
                    reject(403, "Muted by the host");
                  const at = Date.now();
                  const recent = (windows.get(event) || []).filter(
                    (time) => at - time < 5000,
                  );
                  if (recent.length >= 5) reject(429, "Please slow down");
                  if (event === "reaction") {
                    if (!reactions.has(payload.emoji))
                      reject(400, "Choose a supported reaction");
                    value = {
                      userId: String(userId),
                      emoji: payload.emoji,
                      at,
                    };
                  } else {
                    const text =
                      typeof payload.text === "string"
                        ? payload.text.trim()
                        : "";
                    if (!text || text.length > 500)
                      reject(400, "Enter 1 to 500 characters");
                    value = await store.message(
                      roomCode,
                      String(userId),
                      text.replace(/\b(fuck|shit)\w*\b/gi, "•••"),
                      at,
                    );
                  }
                  windows.set(event, [...recent, at]);
                  effects.push(() => publish(roomCode, event, value));
                }
                return { value, effects };
              },
            );
            reply({ success: true, data: result });
          } catch (error) {
            reply({
              success: false,
              error: {
                code:
                  error.code && typeof error.code === "string"
                    ? error.code
                    : "REQUEST_FAILED",
                message: error.status < 500 ? error.message : "Request failed",
              },
            });
          }
        });
      }
    });
  }
  return { ports, register, ready: store.ready };
}
