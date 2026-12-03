import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { libraryError, toPublicTrack } from "./tracks.js";

export const ALLOWED_AUDIO_MIMES = new Set([
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/mp4",
  "audio/aac",
  "audio/flac",
  "audio/webm",
]);

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function extractWavDurationMs(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF") return null;
  if (buffer.toString("ascii", 8, 12) !== "WAVE") return null;
  let offset = 12;
  let byteRate = 0;
  let dataBytes = 0;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    if (chunkId === "fmt " && offset + 24 <= buffer.length) {
      byteRate = buffer.readUInt32LE(offset + 16);
    } else if (chunkId === "data") {
      dataBytes = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  if (byteRate > 0 && dataBytes > 0) {
    return Math.round((dataBytes / byteRate) * 1000);
  }
  return null;
}

export async function extractAudioDurationMs(buffer, mimeType, fallbackMs) {
  const wavMs = extractWavDurationMs(buffer);
  if (wavMs && wavMs >= 1000) return wavMs;

  try {
    const mm = await import("music-metadata");
    const parsed = await mm.parseBuffer(buffer, { mimeType });
    const sec = parsed?.format?.duration;
    if (Number.isFinite(sec) && sec >= 1) {
      return Math.round(sec * 1000);
    }
  } catch {
    // music-metadata not installed or unsupported container; check fallback
  }

  const fb = Number(fallbackMs);
  if (Number.isFinite(fb) && fb >= 1000) return Math.round(fb);
  return null;
}

export function validateUploadMetadata(body, file) {
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const artist = typeof body?.artist === "string" ? body.artist.trim() : "";
  const genre = typeof body?.genre === "string" ? body.genre.trim() : "";
  const licence = typeof body?.licence === "string" ? body.licence.trim() : "";
  const attribution =
    typeof body?.attribution === "string" && body.attribution.trim()
      ? body.attribution.trim()
      : artist;

  if (!title || title.length > 120) {
    throw libraryError(400, "VALIDATION_ERROR", "Title is required (1–120 chars)");
  }
  if (!artist || artist.length > 120) {
    throw libraryError(400, "VALIDATION_ERROR", "Artist is required (1–120 chars)");
  }
  if (!genre || genre.length > 60) {
    throw libraryError(400, "VALIDATION_ERROR", "Genre is required");
  }
  if (!licence || licence.length < 2 || licence.length > 200) {
    throw libraryError(400, "LICENCE_REQUIRED", "Verified licence is required");
  }

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw libraryError(400, "FILE_REQUIRED", "Non-empty audio file is required");
  }
  if (file.buffer.length > MAX_UPLOAD_BYTES) {
    throw libraryError(400, "FILE_TOO_LARGE", "Audio file exceeds 25 MB limit");
  }
  const mime = String(file.mimetype || file.mimeType || "").toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(mime)) {
    throw libraryError(400, "UNSUPPORTED_MIME", `Unsupported audio MIME type: ${mime || "unknown"}`);
  }

  const rawMoods = body?.moods;
  const moods = Array.isArray(rawMoods)
    ? rawMoods.map((m) => String(m).trim()).filter(Boolean)
    : typeof rawMoods === "string"
      ? rawMoods
          .split(",")
          .map((m) => m.trim())
          .filter(Boolean)
      : [];

  return { title, artist, genre, licence, attribution, moods, mime };
}

export async function uploadCloudAudio(
  id,
  file,
  mime,
  { cloudName, apiKey, apiSecret },
) {
  const timestamp = Math.floor(Date.now() / 1000);
  const publicId = `pulsesync/tracks/${id}`;
  const sigBase = `public_id=${publicId}&timestamp=${timestamp}&type=authenticated${apiSecret}`;
  const signature = createHash("sha1").update(sigBase).digest("hex");

  const form = new FormData();
  form.append(
    "file",
    new Blob([file.buffer], { type: mime }),
    file.originalname || `${id}.audio`,
  );
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("public_id", publicId);
  form.append("signature", signature);
  form.append("type", "authenticated");

  const resp = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/video/upload`,
    {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(180000),
    },
  );
  if (resp.status === 403)
    throw libraryError(
      503,
      "CLOUDINARY_PERMISSION",
      "Cloudinary denied this upload. Check the API key's asset create permission.",
    );
  if (!resp.ok) {
    throw libraryError(502, "UPLOAD_FAILED", "Cloudinary upload failed");
  }
  const asset = await resp.json();
  return {
    storageProvider: "cloudinary",
    storageKey: asset.public_id,
    format: asset.format,
    sizeBytes: asset.bytes,
  };
}

export async function storeAudioAsset(
  id,
  file,
  mime,
  trackStore,
  options = {},
) {
  const cloudinaryUrl = options.cloudinaryUrl ?? process.env.CLOUDINARY_URL;
  const s3Bucket = options.s3Bucket ?? process.env.S3_BUCKET;

  if (cloudinaryUrl) {
    const match = /^cloudinary:\/\/([^:]+):([^@]+)@([^/]+)$/i.exec(
      cloudinaryUrl.trim(),
    );
    if (!match) {
      throw libraryError(
        500,
        "STORAGE_CONFIG_ERROR",
        "Invalid CLOUDINARY_URL format",
      );
    }
    const apiKey = decodeURIComponent(match[1]);
    const apiSecret = decodeURIComponent(match[2]);
    const cloudName = match[3];
    if (options.cloudinaryUploader) {
      return options.cloudinaryUploader({
        id,
        file,
        mime,
        cloudName,
        apiKey,
        apiSecret,
      });
    }
    return uploadCloudAudio(id, file, mime, { cloudName, apiKey, apiSecret });
  }

  if (s3Bucket && options.s3Uploader) {
    return options.s3Uploader({ id, file, mime, bucket: s3Bucket });
  }

  if (
    !cloudinaryUrl &&
    process.env.NODE_ENV === "production" &&
    !options.allowLocalUpload
  ) {
    throw libraryError(
      503,
      "UPLOAD_NOT_CONFIGURED",
      "Configure CLOUDINARY_URL or S3_BUCKET for track uploads",
    );
  }

  await mkdir(trackStore.assetDir, { recursive: true });
  const ext = mime.includes("wav")
    ? "wav"
    : mime.includes("ogg")
      ? "ogg"
      : "mp3";
  const key = `${id}.${ext}`;
  await writeFile(join(trackStore.assetDir, key), file.buffer);
  return {
    storageProvider: "local",
    storageKey: key,
  };
}

export function createUploadHandlers(trackStore, ctx, options = {}) {
  async function handleCreateTrack(req, res, next, roomCode = null) {
    try {
      const meta = validateUploadMetadata(req.body, req.file);
      const durationMs = await extractAudioDurationMs(
        req.file.buffer,
        meta.mime,
        req.body?.durationMs,
      );
      if (!durationMs) {
        throw libraryError(
          400,
          "DURATION_UNREADABLE",
          "Could not extract audio duration; provide valid WAV/audio or durationMs",
        );
      }

      const id = `trk-${randomUUID().slice(0, 8)}`;
      const stored = await storeAudioAsset(id, req.file, meta.mime, trackStore, options);

      const doc = await trackStore.createTrack({
        id,
        title: meta.title,
        artist: meta.artist,
        coverUrl: typeof req.body?.coverUrl === "string" && req.body.coverUrl.trim()
          ? req.body.coverUrl.trim()
          : `/api/v1/tracks/${encodeURIComponent(id)}/cover`,
        durationMs,
        genre: meta.genre,
        moods: meta.moods,
        licence: meta.licence,
        attribution: meta.attribution,
        source: "UPLOAD",
        roomCode,
        active: true,
        storageProvider: stored.storageProvider,
        storageKey: stored.storageKey,
        storageFormat: stored.format,
        mimeType: meta.mime,
        sizeBytes: stored.sizeBytes ?? req.file.buffer.length,
        createdBy: String(req.user.id),
        createdAt: Date.now(),
      });

      res.status(201).json({
        success: true,
        data: toPublicTrack(doc),
      });
    } catch (err) {
      next(err);
    }
  }

  async function adminUpload(req, res, next) {
    if (!req.user?.id) {
      return next(libraryError(401, "UNAUTHENTICATED", "Sign in first"));
    }
    if (req.user.role !== "ADMIN") {
      return next(libraryError(403, "FORBIDDEN", "Admin permission required for global uploads"));
    }
    return handleCreateTrack(req, res, next, null);
  }

  async function hostRoomUpload(req, res, next) {
    try {
      if (!req.user?.id) {
        throw libraryError(401, "UNAUTHENTICATED", "Sign in first");
      }
      const code = String(req.params.code || "").trim().toUpperCase();
      if (!code) throw libraryError(400, "INVALID_ROOM", "Room code required");

      const rooms = ctx?.ports?.rooms;
      if (rooms) {
        const room = await rooms.read(code);
        const member = await rooms.requireMember(room, String(req.user.id));
        if (member.role !== "HOST") {
          throw libraryError(403, "FORBIDDEN", "Only the room HOST may upload private room tracks");
        }
      }
      return handleCreateTrack(req, res, next, code);
    } catch (err) {
      next(err);
    }
  }

  async function adminListTracks(req, res, next) {
    try {
      if (!req.user?.id) throw libraryError(401, "UNAUTHENTICATED", "Sign in first");
      if (req.user.role !== "ADMIN") throw libraryError(403, "FORBIDDEN", "Admin permission required");
      const data = await trackStore.listTracks(req.query, { includeInactive: true });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async function adminUpdateTrack(req, res, next) {
    try {
      if (!req.user?.id) throw libraryError(401, "UNAUTHENTICATED", "Sign in first");
      if (req.user.role !== "ADMIN") throw libraryError(403, "FORBIDDEN", "Admin permission required");
      const patch = {};
      if (typeof req.body?.active === "boolean") patch.active = req.body.active;
      if (typeof req.body?.title === "string" && req.body.title.trim()) patch.title = req.body.title.trim();
      if (typeof req.body?.licence === "string" && req.body.licence.trim()) patch.licence = req.body.licence.trim();
      const updated = await trackStore.updateTrack(String(req.params.id), patch);
      if (!updated) throw libraryError(404, "TRACK_NOT_FOUND", "Track not found");
      res.json({ success: true, data: { ...toPublicTrack(updated), active: updated.active !== false } });
    } catch (err) {
      next(err);
    }
  }

  async function adminStats(req, res, next) {
    try {
      if (!req.user?.id) throw libraryError(401, "UNAUTHENTICATED", "Sign in first");
      if (req.user.role !== "ADMIN") throw libraryError(403, "FORBIDDEN", "Admin permission required");
      const data = await trackStore.stats();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  return {
    adminUpload,
    hostRoomUpload,
    adminListTracks,
    adminUpdateTrack,
    adminStats,
  };
}
