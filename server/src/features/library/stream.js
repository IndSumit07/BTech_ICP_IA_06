import {v2 as cloudinary} from "cloudinary";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { libraryError } from "./tracks.js";
import { renderCoverSvg } from "../../../../docs/library/catalogue.mjs";

export function signStreamTicket(payload, secret, ttlSec = 3600, nowMs = Date.now()) {
  const ttl = Math.max(1, Number(ttlSec) || 3600);
  const body = {
    trackId: String(payload.trackId),
    userId: String(payload.userId),
    code: payload.code ? String(payload.code).toUpperCase() : null,
    preview: Boolean(payload.preview),
    exp: Math.floor(nowMs / 1000) + ttl,
  };
  const encoded = Buffer.from(JSON.stringify(body)).toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyStreamTicket(token, expectedTrackId, secret, nowMs = Date.now()) {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    throw libraryError(401, "INVALID_TICKET", "Invalid stream ticket");
  }
  const [encoded, sig] = token.split(".", 2);
  const expectedSig = createHmac("sha256", secret).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw libraryError(401, "INVALID_TICKET", "Stream ticket signature mismatch");
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw libraryError(401, "INVALID_TICKET", "Malformed stream ticket");
  }
  if (!payload || typeof payload.exp !== "number" || payload.exp * 1000 <= nowMs) {
    throw libraryError(401, "TICKET_EXPIRED", "Stream ticket has expired");
  }
  if (String(payload.trackId) !== String(expectedTrackId)) {
    throw libraryError(403, "TICKET_MISMATCH", "Stream ticket does not match track");
  }
  return payload;
}

export function parseByteRange(rangeHeader, totalBytes) {
  if (!rangeHeader || typeof rangeHeader !== "string") {
    return { partial: false, start: 0, end: totalBytes - 1 };
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;

  let start;
  let end;
  if (rawStart === "") {
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    start = Math.max(0, totalBytes - suffixLen);
    end = totalBytes - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? totalBytes - 1 : Math.min(Number(rawEnd), totalBytes - 1);
  }
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= totalBytes ||
    end < start
  ) {
    return null;
  }
  return { partial: true, start, end };
}

export function computePreviewByteLimit(totalBytes, durationMs, previewMs = 10000) {
  if (!Number.isFinite(durationMs) || durationMs <= previewMs) return totalBytes;
  const ratio = previewMs / durationMs;
  return Math.min(totalBytes, Math.max(Math.min(totalBytes, 44 + 16000), Math.floor(totalBytes * ratio)));
}

export function createStreamHandlers(trackStore, ctx, options = {}) {
  const getSecret = () =>
    options.secret || process.env.JWT_SECRET || "ps06-dev-stream-secret";
  const getTtlSec = () =>
    Number(options.ttlSec ?? process.env.STREAM_URL_TTL_SEC ?? 3600);
  const now = () => (options.now ? options.now() : Date.now());

  async function assertRoomMember(code, userId) {
    const rooms = ctx?.ports?.rooms;
    if (!rooms) return;
    const room = await rooms.read(code);
    await rooms.requireMember(room, String(userId));
  }

  async function issueTicket(req, res, next) {
    try {
      if (!req.user?.id) {
        throw libraryError(401, "UNAUTHENTICATED", "Sign in first");
      }
      const trackId = String(req.params.id);
      const preview = Boolean(req.body?.preview);
      const code = req.body?.code ? String(req.body.code).trim().toUpperCase() : null;

      if (!preview && !code) {
        throw libraryError(
          400,
          "ROOM_REQUIRED",
          "Room code is required for full playback; use preview=true for catalogue preview",
        );
      }

      if (code) {
        await assertRoomMember(code, req.user.id);
      }

      await trackStore.getPlayable(trackId, code);

      const ttl = preview ? Math.min(getTtlSec(), 300) : getTtlSec();
      const ts = now();
      const ticket = signStreamTicket(
        { trackId, userId: req.user.id, code, preview },
        getSecret(),
        ttl,
        ts,
      );

      res.json({
        success: true,
        data: {
          url: `/api/v1/tracks/${encodeURIComponent(trackId)}/stream?ticket=${encodeURIComponent(ticket)}`,
          expiresAt: ts + ttl * 1000,
          preview,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async function streamTrack(req, res, next) {
    try {
      const trackId = String(req.params.id);
      const ticketParam = req.query?.ticket;
      let authContext;

      if (ticketParam) {
        authContext = verifyStreamTicket(
          String(ticketParam),
          trackId,
          getSecret(),
          now(),
        );
      } else {
        if (!req.user?.id) {
          throw libraryError(401, "UNAUTHENTICATED", "Stream ticket or bearer token required");
        }
        const preview = req.query?.preview === "1" || req.query?.preview === "true";
        const code = req.query?.code ? String(req.query.code).trim().toUpperCase() : null;
        if (!preview && !code) {
          throw libraryError(400, "ROOM_REQUIRED", "Room code required for full stream");
        }
        if (code) await assertRoomMember(code, req.user.id);
        authContext = { userId: String(req.user.id), code, preview };
      }

      if(authContext.code) await assertRoomMember(authContext.code,authContext.userId);
      await trackStore.getPlayable(trackId, authContext.code);
      const raw = await trackStore.findRawById(trackId);
      if (!raw) throw libraryError(404, "TRACK_NOT_FOUND", "Track not found");

      if (raw.storageProvider === "s3") {
        if (options.resolveRemoteUrl) {
          const signedUrl = await options.resolveRemoteUrl(raw, authContext);
          return res.redirect(302, signedUrl);
        }
        if (raw.remoteSignedUrl) {
          return res.redirect(302, raw.remoteSignedUrl);
        }
        throw libraryError(503, "STORAGE_UNAVAILABLE", "Remote media resolver not configured");
      }

      const filePath = join(trackStore.assetDir, raw.storageKey || `${trackId}.wav`);
      const remote = raw.storageProvider === "cloudinary";
      if (!remote && !existsSync(filePath)) {
        throw libraryError(404, "MEDIA_MISSING", "Audio asset file not found");
      }

      const size = remote ? raw.sizeBytes : statSync(filePath).size;
      const effectiveTotal = authContext.preview
        ? computePreviewByteLimit(size, raw.durationMs, 10000)
        : size;

      const rangeHeader = req.headers?.range;
      const parsed = parseByteRange(rangeHeader, effectiveTotal);
      if (rangeHeader && !parsed) {
        res.status(416);
        res.setHeader("Content-Range", `bytes */${effectiveTotal}`);
        return res.end();
      }

      const { partial, start, end } = parsed || {
        partial: false,
        start: 0,
        end: effectiveTotal - 1,
      };
      const chunkLength = end - start + 1;

      let source;
      if (remote) {
        const config = new URL(
          ctx.config?.cloudinaryUrl || process.env.CLOUDINARY_URL,
        );
        const url = cloudinary.url(raw.storageKey, {
          cloud_name: config.hostname,
          api_secret: decodeURIComponent(config.password),
          resource_type: "video",
          type: "authenticated",
          secure: true,
          sign_url: true,
          format: raw.storageFormat,
        });
        const controller = new AbortController();
        res.once("close", () => controller.abort());
        const response = await fetch(url, {
          headers: { Range: `bytes=${start}-${end}` },
          signal: controller.signal,
        });
        if (!response.ok)
          throw libraryError(
            502,
            "MEDIA_UNAVAILABLE",
            "Cloud media could not be loaded",
          );
        // Some CDN nodes return the full asset on a cache miss. Enforce the
        // requested interval on the server before sending anything to the player.
        source = Readable.from(
          (async function* () {
            let skip = response.status === 206 ? 0 : start,
              left = chunkLength;
            for await (const bytes of response.body) {
              const offset = Math.min(skip, bytes.length);
              skip -= offset;
              const chunk = bytes.subarray(offset, offset + left);
              if (chunk.length) {
                yield chunk;
                left -= chunk.length;
              }
              if (!left) break;
            }
          })(),
        );
      } else {
        source = createReadStream(filePath, { start, end });
      }
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Content-Type", raw.mimeType || "audio/wav");
      res.setHeader("Content-Length", String(chunkLength));
      res.setHeader("Cache-Control", "private, no-store");
      if (authContext.preview) {
        res.setHeader("X-Preview-Limit-Sec", "10");
      }

      if (partial || authContext.preview) {
        res.status(206);
        res.setHeader("Content-Range", `bytes ${start}-${end}/${effectiveTotal}`);
      } else {
        res.status(200);
      }

      await pipeline(source,res);
    } catch (err) {
      next(err);
    }
  }

  async function serveCover(req, res, next) {
    try {
      const trackId = String(req.params.id);
      const raw = await trackStore.findRawById(trackId);
      if (!raw || raw.active === false) {
        throw libraryError(404, "COVER_NOT_FOUND", "Track cover not found");
      }
      const coverPath = join(trackStore.assetDir, `${trackId}.svg`);
      res.status(200);
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Content-Type", "image/svg+xml");
      res.setHeader("Cache-Control", "public, max-age=3600");
      if (!existsSync(coverPath)) {
        const hue = Array.from(trackId).reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 360, 0);
        return res.send(renderCoverSvg({ id: "cover", hue }));
      }
      createReadStream(coverPath).pipe(res);
    } catch (err) {
      next(err);
    }
  }

  return {
    issueTicket,
    streamTrack,
    serveCover,
  };
}
