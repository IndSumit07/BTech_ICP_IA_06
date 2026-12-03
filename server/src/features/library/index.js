import { createTrackStore, libraryError } from "./tracks.js";
import { createStreamHandlers } from "./stream.js";
import { createUploadHandlers, MAX_UPLOAD_BYTES } from "./uploads.js";

async function buildUploadMiddleware() {
  try {
    const { default: multer } = await import("multer");
    return multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }).single("audio");
  } catch {
    return (req, _res, next) => next();
  }
}

export function createFeature(ctx = {}, options = {}) {
  const trackStore = createTrackStore(ctx.db, options);
  const stream = createStreamHandlers(trackStore, ctx, {secret:ctx.config?.jwtSecret,ttlSec:ctx.config?.streamUrlTtlSec,...options});
  const uploads = createUploadHandlers(trackStore, ctx, {cloudinaryUrl:ctx.config?.cloudinaryUrl,...options});

  const ports = {
    getPlayable: trackStore.getPlayable,
  };

  function register({ router }) {
    if (!router) return;

    const uploadMiddlewarePromise = buildUploadMiddleware();
    const withUpload = (req, res, next) => {
      if (req.file) return next();
      uploadMiddlewarePromise.then((mw) => mw(req, res, next), next);
    };

    router.get("/tracks", ctx.authGuards.requireAuth, async (req, res, next) => {
      try {
        const roomCode = typeof req.query?.roomCode === "string" ? req.query.roomCode.trim().toUpperCase() : "";
        if (roomCode && req.user?.id && ctx?.ports?.rooms) {
          const room = await ctx.ports.rooms.read(roomCode);
          await ctx.ports.rooms.requireMember(room, String(req.user.id));
        }
        const data = await trackStore.listTracks(req.query);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    });

    router.get("/tracks/:id", ctx.authGuards.requireAuth, async (req, res, next) => {
      try {
        const code = typeof req.query?.code === "string" ? req.query.code.trim() : undefined;
        if(code) ctx.ports.rooms.requireMember(await ctx.ports.rooms.read(code),req.user.id);
        const track = await trackStore.getPlayable(String(req.params.id), code);
        res.json({ success: true, data: track });
      } catch (err) {
        next(err);
      }
    });

    router.get("/tracks/:id/cover", stream.serveCover);
    router.post("/tracks/:id/ticket", stream.issueTicket);
    router.get("/tracks/:id/stream", stream.streamTrack);

    router.post("/admin/tracks", withUpload, uploads.adminUpload);
    router.get("/admin/tracks", uploads.adminListTracks);
    router.patch("/admin/tracks/:id", uploads.adminUpdateTrack);
    router.get("/admin/stats", uploads.adminStats);

    router.post("/rooms/:code/tracks", withUpload, uploads.hostRoomUpload);
  }

  return {
    ports,
    register,
    seed: trackStore.seed,
    ready: trackStore.ready,
    trackStore,
    libraryError,
  };
}
