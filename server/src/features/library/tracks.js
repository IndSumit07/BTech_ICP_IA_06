import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BATCH_31_40_SPECS,
  renderCoverSvg,
  renderTrackAudioBuffer,
} from "../../../../docs/library/catalogue.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../../..");

export function libraryError(status, code, message, details) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  if (details !== undefined) err.details = details;
  return err;
}

export function toPublicTrack(doc) {
  if (!doc) return null;
  const id = String(doc.id);
  return {
    id,
    title: doc.title,
    artist: doc.artist,
    coverUrl: doc.coverUrl || `/api/v1/tracks/${encodeURIComponent(id)}/cover`,
    durationMs: Number(doc.durationMs),
    genre: doc.genre,
    moods: Array.isArray(doc.moods) ? [...doc.moods] : [],
    licence: doc.licence,
    attribution: doc.attribution,
    ...(doc.roomCode ? { roomCode: doc.roomCode } : {}),
  };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildMemoryStore() {
  const rows = new Map();
  return {
    isMemory: true,
    async ready() {},
    async findById(id) {
      return rows.get(String(id)) || null;
    },
    async upsertById(track) {
      const existing = rows.get(String(track.id));
      if (!existing) {
        rows.set(String(track.id), { ...track });
        return { inserted: true };
      }
      return { inserted: false };
    },
    async create(track) {
      rows.set(String(track.id), { ...track });
      return { ...track };
    },
    async updateById(id, patch) {
      const existing = rows.get(String(id));
      if (!existing) return null;
      const next = { ...existing, ...patch };
      rows.set(String(id), next);
      return { ...next };
    },
    async query({ search, genre, mood, roomCode, includeInactive, sort, page, limit }) {
      let list = Array.from(rows.values());
      if (!includeInactive) list = list.filter((t) => t.active !== false);
      if (roomCode) {
        const upper = String(roomCode).toUpperCase();
        list = list.filter((t) => !t.roomCode || String(t.roomCode).toUpperCase() === upper);
      } else if (!includeInactive) {
        list = list.filter((t) => !t.roomCode);
      }
      if (genre) {
        const g = genre.toLowerCase();
        list = list.filter((t) => String(t.genre || "").toLowerCase() === g);
      }
      if (mood) {
        const m = mood.toLowerCase();
        list = list.filter((t) =>
          (t.moods || []).some((entry) => String(entry).toLowerCase() === m),
        );
      }
      if (search) {
        const q = search.toLowerCase();
        list = list.filter(
          (t) =>
            String(t.title || "").toLowerCase().includes(q) ||
            String(t.artist || "").toLowerCase().includes(q) ||
            String(t.genre || "").toLowerCase().includes(q) ||
            (t.moods || []).some((m) => String(m).toLowerCase().includes(q)),
        );
      }

      list.sort((a, b) => {
        if (sort === "title") return String(a.title).localeCompare(String(b.title));
        if (sort === "artist") return String(a.artist).localeCompare(String(b.artist));
        if (sort === "duration") return Number(a.durationMs) - Number(b.durationMs);
        if (sort === "newest") return Number(b.createdAt || 0) - Number(a.createdAt || 0);
        return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
      });

      const total = list.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const start = (page - 1) * limit;
      const items = list.slice(start, start + limit);
      return { items, page, limit, total, totalPages };
    },
    async stats() {
      const all = Array.from(rows.values());
      const genres = {};
      for (const t of all) {
        genres[t.genre] = (genres[t.genre] || 0) + 1;
      }
      return {
        totalTracks: all.length,
        activeTracks: all.filter((t) => t.active !== false).length,
        privateTracks: all.filter((t) => Boolean(t.roomCode)).length,
        genres,
      };
    },
  };
}

function buildMongooseStore(db) {
  const Schema = db.base.Schema;
  const modelName = "LibraryTrack";
  let TrackModel = db.models[modelName];
  if (!TrackModel) {
    const schema = new Schema(
      {
        id: { type: String, required: true, unique: true },
        title: { type: String, required: true, trim: true },
        artist: { type: String, required: true, trim: true },
        coverUrl: { type: String, default: "" },
        durationMs: { type: Number, required: true, min: 1000 },
        genre: { type: String, required: true, trim: true },
        moods: { type: [String], default: [] },
        licence: { type: String, required: true, trim: true },
        attribution: { type: String, required: true, trim: true },
        source: { type: String, default: "OWN" },
        roomCode: { type: String, default: null },
        active: { type: Boolean, default: true },
        storageProvider: { type: String, default: "generated" },
        storageKey: { type: String, default: "" },
        storageFormat: String,
        mimeType: { type: String, default: "audio/wav" },
        sizeBytes: { type: Number, default: 0 },
        createdBy: { type: String, default: "seed" },
        createdAt: { type: Number, default: () => Date.now() },
      },
      { versionKey: false },
    );
    schema.index({ genre: 1, active: 1 });
    schema.index({ roomCode: 1, active: 1 });
    schema.index({ moods: 1 });
    TrackModel = db.model(modelName, schema);
  }

  return {
    isMemory: false,
    model: TrackModel,
    ready: () => TrackModel.init(),
    async findById(id) {
      return TrackModel.findOne({ id: String(id) }).lean();
    },
    async upsertById(track) {
      const res = await TrackModel.updateOne(
        { id: String(track.id) },
        { $setOnInsert: track },
        { upsert: true },
      );
      return { inserted: Boolean(res.upsertedCount) };
    },
    async create(track) {
      const doc = await TrackModel.create(track);
      return doc.toObject();
    },
    async updateById(id, patch) {
      return TrackModel.findOneAndUpdate(
        { id: String(id) },
        { $set: patch },
        { new: true },
      ).lean();
    },
    async query({ search, genre, mood, roomCode, includeInactive, sort, page, limit }) {
      const filter = {};
      if (!includeInactive) filter.active = true;
      if (roomCode) {
        const upper = String(roomCode).toUpperCase();
        filter.$or = [{ roomCode: null }, { roomCode: upper }];
      } else if (!includeInactive) {
        filter.roomCode = null;
      }
      if (genre) {
        filter.genre = new RegExp(`^${escapeRegex(genre)}$`, "i");
      }
      if (mood) {
        filter.moods = new RegExp(`^${escapeRegex(mood)}$`, "i");
      }
      if (search) {
        const rx = new RegExp(escapeRegex(search), "i");
        const searchOr = [
          { title: rx },
          { artist: rx },
          { genre: rx },
          { moods: rx },
        ];
        if (filter.$or) {
          filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
          delete filter.$or;
        } else {
          filter.$or = searchOr;
        }
      }

      const sortMap = {
        title: { title: 1, id: 1 },
        artist: { artist: 1, title: 1 },
        duration: { durationMs: 1, id: 1 },
        newest: { createdAt: -1, id: 1 },
      };
      const sortObj = sortMap[sort] || { createdAt: 1, id: 1 };

      const [items, total] = await Promise.all([
        TrackModel.find(filter)
          .sort(sortObj)
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        TrackModel.countDocuments(filter),
      ]);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      return { items, page, limit, total, totalPages };
    },
    async stats() {
      const [totalTracks, activeTracks, privateTracks, genreGroups] = await Promise.all([
        TrackModel.countDocuments({}),
        TrackModel.countDocuments({ active: true }),
        TrackModel.countDocuments({ roomCode: { $ne: null } }),
        TrackModel.aggregate([{ $group: { _id: "$genre", count: { $sum: 1 } } }]),
      ]);
      const genres = {};
      for (const g of genreGroups) genres[g._id || "Unknown"] = g.count;
      return { totalTracks, activeTracks, privateTracks, genres };
    },
  };
}

export function createTrackStore(db, { mediaDir } = {}) {
  const store = db ? buildMongooseStore(db) : buildMemoryStore();
  const assetDir =
    mediaDir || resolve(REPO_ROOT, "server/data/library-assets");

  async function buildSeedManifest() {
    const manifest = [];
    // Batch 31-40 (Member 4 verified original tracks)
    const titles = ['Dawn Signal','Sunday Steps','Metro Lines','After Rain','Peach Sunset','Coastal Air','Paper Lantern','Night Bus','Soft Signal','Summer Tape','Open Water','Morning Train','City Windows','Warm Static','Rose Quartz','Northern Sky','Quiet Streets','Green Line','Slow Current','Evening Lights'];
    const sessionTracks = titles.map((title,i) => {
      const base=BATCH_31_40_SPECS[i%10];
      return {...base,id:String(i+1).padStart(2,'0'),title,baseMidi:base.baseMidi+2+Math.floor(i/10)*4,bpm:base.bpm+i+1,bars:i===0?64:12,hue:(base.hue+8*i)%360,moods:['session']};
    });
    for (const spec of [...sessionTracks,...BATCH_31_40_SPECS]) {
      const { audio, durationMs } = renderTrackAudioBuffer(spec);
      manifest.push({
        id: spec.id,
        title: spec.title,
        artist: "PulseSync Library Ensemble",
        genre: spec.genre,
        moods: spec.moods,
        durationMs,
        source: "OWN",
        licence: "CC0-1.0 / Original project audio and SVG artwork for PS06",
        attribution: "PulseSync Library Ensemble (Member 4 deterministic synth)",
        audioBuffer: audio,
        coverSvg: renderCoverSvg(spec),
      });
    }

    // Import Batch 21-30 from M3's verified generator if present
    const m3Script = resolve(REPO_ROOT, "docs/community/catalogue.mjs");
    if (existsSync(m3Script)) {
      const m3Dir = join(assetDir, "batch-21-30");
      await mkdir(m3Dir, { recursive: true });
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      await promisify(execFile)(process.execPath, [m3Script, m3Dir]);
      const m3Json = JSON.parse(await readFile(join(m3Dir, "tracks.json"), "utf8"));
      for (const row of m3Json) {
        manifest.push({
          ...row,
          audioPath: join(m3Dir, row.audioFile),
          coverPath: join(m3Dir, row.coverFile),
        });
      }
    }

    // Import M1 (01-10) or M2 (11-20) verified tracks.json if present
    for (const dirName of ["rooms", "playback"]) {
      const jsonPath = resolve(REPO_ROOT, `docs/${dirName}/tracks.json`);
      if (existsSync(jsonPath)) {
        const rows = JSON.parse(await readFile(jsonPath, "utf8"));
        for (const row of rows) {
          if (row.id && row.title && row.licence && row.durationMs) {
            manifest.push({
              ...row,
              audioPath: row.audioFile ? resolve(REPO_ROOT, `docs/${dirName}`, row.audioFile) : undefined,
              coverPath: row.coverFile ? resolve(REPO_ROOT, `docs/${dirName}`, row.coverFile) : undefined,
            });
          }
        }
      }
    }

    return manifest;
  }

  async function seed() {
    await mkdir(assetDir, { recursive: true });
    const manifest = await buildSeedManifest();
    let inserted = 0;

    for (const entry of manifest) {
      const audioFile = `${entry.id}.wav`;
      const coverFile = `${entry.id}.svg`;
      const targetAudio = join(assetDir, audioFile);
      const targetCover = join(assetDir, coverFile);

      let sizeBytes = 0;
      if (entry.audioBuffer) {
        await writeFile(targetAudio, entry.audioBuffer);
        sizeBytes = entry.audioBuffer.length;
      } else if (entry.audioPath && existsSync(entry.audioPath)) {
        const buf = await readFile(entry.audioPath);
        await writeFile(targetAudio, buf);
        sizeBytes = buf.length;
      }

      if (entry.coverSvg) {
        await writeFile(targetCover, entry.coverSvg, "utf8");
      } else if (entry.coverPath && existsSync(entry.coverPath)) {
        const svg = await readFile(entry.coverPath, "utf8");
        await writeFile(targetCover, svg, "utf8");
      }

      const res = await store.upsertById({
        id: String(entry.id),
        title: entry.title,
        artist: entry.artist,
        coverUrl: `/api/v1/tracks/${encodeURIComponent(entry.id)}/cover`,
        durationMs: Number(entry.durationMs),
        genre: entry.genre,
        moods: Array.isArray(entry.moods) ? entry.moods : [],
        licence: entry.licence,
        attribution: entry.attribution,
        source: entry.source || "OWN",
        roomCode: null,
        active: true,
        storageProvider: "local",
        storageKey: audioFile,
        mimeType: "audio/wav",
        sizeBytes,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      if (res.inserted) inserted++;
    }

    return { total: manifest.length, inserted };
  }

  async function getPlayable(trackId, code) {
    if (!trackId || typeof trackId !== "string") {
      throw libraryError(400, "INVALID_TRACK_ID", "Track ID is required");
    }
    const track = await store.findById(trackId);
    if (!track) {
      throw libraryError(404, "TRACK_NOT_FOUND", "Track not found");
    }
    if (track.active === false) {
      throw libraryError(403, "TRACK_UNAVAILABLE", "Track is currently inactive");
    }
    if (!track.licence || !String(track.licence).trim()) {
      throw libraryError(403, "LICENCE_REQUIRED", "Track lacks a verified licence");
    }
    if (track.roomCode) {
      const normalized = code ? String(code).trim().toUpperCase() : "";
      if (!normalized || normalized !== String(track.roomCode).toUpperCase()) {
        throw libraryError(
          403,
          "PRIVATE_TRACK_FORBIDDEN",
          "This private track is only playable inside its room",
        );
      }
    }
    return toPublicTrack(track);
  }

  async function listTracks(query = {}, { includeInactive = false } = {}) {
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    if (!Number.isSafeInteger(page) || page < 1) {
      throw libraryError(400, "INVALID_PAGE", "page must be a positive integer");
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw libraryError(400, "INVALID_LIMIT", "limit must be between 1 and 100");
    }
    const result = await store.query({
      search: typeof query.search === "string" ? query.search.trim() : "",
      genre: typeof query.genre === "string" ? query.genre.trim() : "",
      mood: typeof query.mood === "string" ? query.mood.trim() : "",
      roomCode: typeof query.roomCode === "string" ? query.roomCode.trim() : "",
      includeInactive,
      sort: typeof query.sort === "string" ? query.sort.trim() : "",
      page,
      limit,
    });
    return {
      ...result,
      items: result.items.map(row=>includeInactive ? {...toPublicTrack(row),active:row.active!==false} : toPublicTrack(row)),
    };
  }

  return {
    store,
    assetDir,
    ready: store.ready,
    seed,
    getPlayable,
    listTracks,
    findRawById: (id) => store.findById(id),
    createTrack: (track) => store.create(track),
    updateTrack: (id, patch) => store.updateById(id, patch),
    stats: () => store.stats(),
  };
}
