import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  asyncHandler,
  created,
  httpError,
  ok,
  validateBody,
  validateQuery,
} from '../../app/security.js';
import { normalizeRoomCode } from '../../app/roomStore.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6) {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

export const createRoomSchema = z.object({
  name: z
    .string({ required_error: 'Room name is required' })
    .trim()
    .min(2, 'Room name must be at least 2 characters')
    .max(80, 'Room name must be at most 80 characters'),
  coverUrl: z
    .string()
    .trim()
    .max(500, 'Cover URL is too long')
    .optional()
    .default(''),
  isPublic: z.boolean().optional().default(true),
});

export const listPublicRoomsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(12),
  sort: z.enum(['newest', 'listeners']).optional().default('listeners'),
  search: z.string().trim().max(80).optional().default(''),
});

export function buildRoomSnapshot(room, { ports, activeIds = [], serverNow = Date.now(), clientUrl = '' } = {}) {
  const queue = ports?.community?.queueView
    ? ports.community.queueView(room)
    : {
        items: Array.isArray(room.queue) ? room.queue : [],
        version: room.queueVersion ?? 0,
      };

  const playbackView = ports?.playback?.view
    ? ports.playback.view(room)
    : {
        trackId: room.playback?.trackId ?? null,
        isPlaying: Boolean(room.playback?.isPlaying),
        positionMs: room.playback?.positionMs ?? 0,
        durationMs: room.playback?.durationMs ?? 0,
        updatedAtServer: room.playback?.updatedAtServer ?? serverNow,
        version: room.playback?.version ?? 0,
        currentItem: room.currentItem ?? null,
      };

  const currentItem = room.currentItem ?? playbackView.currentItem ?? null;
  const baseOrigin = clientUrl ? clientUrl.replace(/\/$/, '') : '';
  const invitePath = `/room/${room.code}`;

  return {
    code: room.code,
    name: room.name,
    coverUrl: room.coverUrl || '',
    isPublic: Boolean(room.isPublic),
    status: room.status || 'ACTIVE',
    hostId: String(room.hostId),
    settings: {
      whoCanAdd: room.settings?.whoCanAdd || 'EVERYONE',
      skipThresholdPct: room.settings?.skipThresholdPct ?? 60,
    },
    inviteCode: room.code,
    inviteUrl: baseOrigin ? `${baseOrigin}${invitePath}` : invitePath,
    members: (room.members || []).map((m) => ({
      userId: String(m.userId),
      name: m.name,
      role: m.role,
      joinedAt: m.joinedAt,
      muted: Boolean(m.muted),
    })),
    activeUserIds: activeIds,
    queue,
    playback: playbackView,
    currentItem,
    serverNow,
  };
}

export function createRoomService({ Room, User, roomStore, ports, config }) {
  async function generateUniqueCode() {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateRoomCode(6);
      const exists = await Room.exists({ code });
      if (!exists) return code;
    }
    throw httpError(500, 'INTERNAL_ERROR', 'Unable to allocate unique room code');
  }

  async function recordRecentRoom(userId, room) {
    if (!User || !userId || !room) return;
    const user = await User.findById(userId);
    if (!user) return;
    const existing = Array.isArray(user.recentRooms) ? user.recentRooms : [];
    const filtered = existing.filter((entry) => entry.code !== room.code);
    user.recentRooms = [
      { code: room.code, name: room.name, joinedAt: Date.now() },
      ...filtered,
    ].slice(0, 10);
    await user.save();
  }

  async function createRoom(user, { name, coverUrl, isPublic }) {
    const code = await generateUniqueCode();
    const now = Date.now();
    const uid = String(user.userId);
    const room = await Room.create({
      code,
      name: name.trim(),
      coverUrl: (coverUrl || '').trim(),
      isPublic: Boolean(isPublic),
      status: 'ACTIVE',
      hostId: uid,
      settings: { whoCanAdd: 'EVERYONE', skipThresholdPct: 60 },
      members: [
        {
          userId: uid,
          name: user.name,
          role: 'HOST',
          joinedAt: now,
          muted: false,
        },
      ],
      bannedUserIds: [],
      emptySince: now,
      createdAtMs: now,
    });

    await recordRecentRoom(uid, room);

    return buildRoomSnapshot(room, {
      ports,
      activeIds: roomStore.activeIds(code),
      serverNow: now,
      clientUrl: config.clientUrls?.[0] || '',
    });
  }

  async function listPublicRooms({ page, limit, sort, search }) {
    const filter = { isPublic: true, status: 'ACTIVE' };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { code: { $regex: escaped, $options: 'i' } },
      ];
    }

    const rooms = await Room.find(filter).lean();
    const enriched = rooms.map((room) => {
      const activeIds = roomStore.activeIds(room.code);
      return {
        code: room.code,
        name: room.name,
        coverUrl: room.coverUrl || '',
        isPublic: true,
        activeCount: activeIds.length,
        memberCount: Array.isArray(room.members) ? room.members.length : 0,
        currentTrack: room.playback?.trackId
          ? {
              trackId: room.playback.trackId,
              isPlaying: Boolean(room.playback.isPlaying),
            }
          : null,
        createdAtMs: room.createdAtMs || 0,
      };
    });

    enriched.sort((a, b) => {
      if (sort === 'newest') {
        return b.createdAtMs - a.createdAtMs || a.code.localeCompare(b.code);
      }
      return (
        b.activeCount - a.activeCount ||
        b.createdAtMs - a.createdAtMs ||
        a.code.localeCompare(b.code)
      );
    });

    const total = enriched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const items = enriched.slice(start, start + limit);

    return {
      items,
      page: safePage,
      limit,
      total,
      totalPages,
    };
  }

  async function listRecentRooms(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw httpError(401, 'UNAUTHORIZED', 'User account not found');
    }
    const entries = Array.isArray(user.recentRooms) ? user.recentRooms : [];
    const codes = entries.map((e) => e.code);
    const activeRooms = codes.length
      ? await Room.find({ code: { $in: codes }, status: 'ACTIVE' }).lean()
      : [];
    const byCode = new Map(activeRooms.map((r) => [r.code, r]));

    const items = entries
      .filter((entry) => byCode.has(entry.code))
      .map((entry) => {
        const room = byCode.get(entry.code);
        return {
          code: room.code,
          name: room.name,
          coverUrl: room.coverUrl || '',
          isPublic: Boolean(room.isPublic),
          activeCount: roomStore.activeIds(room.code).length,
          joinedAt: entry.joinedAt,
        };
      });

    return { items };
  }

  async function getRoomSnapshot(code, userId) {
    const normalized = normalizeRoomCode(code);
    const room = await roomStore.read(normalized);
    if (room.status === 'CLOSED') {
      throw httpError(404, 'NOT_FOUND', 'Room has closed');
    }
    if ((room.bannedUserIds || []).includes(String(userId))) {
      throw httpError(403, 'FORBIDDEN', 'You are banned from this room');
    }
    return buildRoomSnapshot(room, {
      ports,
      activeIds: roomStore.activeIds(normalized),
      serverNow: Date.now(),
      clientUrl: config.clientUrls?.[0] || '',
    });
  }

  return {
    createRoom,
    listPublicRooms,
    listRecentRooms,
    getRoomSnapshot,
    recordRecentRoom,
  };
}

export function registerRoomRoutes({ router, roomService, requireAuth }) {
  router.post(
    '/rooms',
    requireAuth,
    validateBody(createRoomSchema),
    asyncHandler(async (req, res) => {
      const snapshot = await roomService.createRoom(req.user, req.body);
      return created(res, snapshot, 'Room created');
    })
  );

  router.get(
    '/rooms/public',
    requireAuth,
    validateQuery(listPublicRoomsQuerySchema),
    asyncHandler(async (req, res) => {
      const result = await roomService.listPublicRooms(req.validatedQuery);
      return ok(res, result);
    })
  );

  router.get(
    '/rooms/recent',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await roomService.listRecentRooms(req.user.userId);
      return ok(res, result);
    })
  );

  router.get(
    '/rooms/:code',
    requireAuth,
    asyncHandler(async (req, res) => {
      const snapshot = await roomService.getRoomSnapshot(req.params.code, req.user.userId);
      return ok(res, snapshot);
    })
  );
}
