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

export const updateRoomSettingsSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  isPublic: z.boolean().optional(),
  whoCanAdd: z.enum(['EVERYONE', 'DJ_ONLY']).optional(),
  skipThresholdPct: z.number().int().min(1).max(100).optional(),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(['DJ', 'LISTENER']),
});

export const muteMemberSchema = z.object({
  muted: z.boolean(),
});

export const adminBanUserSchema = z.object({
  isBanned: z.boolean(),
  banReason: z.string().trim().max(240).optional().default(''),
});

export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'ADMIN') {
    return next(httpError(403, 'FORBIDDEN', 'Platform admin permissions required'));
  }
  return next();
}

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

export function createRoomService({
  Room,
  User,
  roomStore,
  ports,
  config,
  ioRef,
  onRoomEmpty,
}) {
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

  async function syncRoomSocketRoles(code, members) {
    const io = typeof ioRef === 'function' ? ioRef() : ioRef;
    if (!io || typeof io.in !== 'function') return;
    const roleByUser = new Map(members.map((m) => [String(m.userId), m.role]));
    const sockets = await io.in(code).fetchSockets();
    for (const s of sockets) {
      const uid = String(s.data?.userId || '');
      if (roleByUser.has(uid)) {
        s.data.role = roleByUser.get(uid);
      }
    }
  }

  async function evictUserSockets(code, targetUserId, eventName, reason) {
    const io = typeof ioRef === 'function' ? ioRef() : ioRef;
    if (!io || typeof io.in !== 'function') return;
    const sockets = await io.in(code).fetchSockets();
    for (const s of sockets) {
      if (String(s.data?.userId) === String(targetUserId)) {
        s.emit(eventName, { code, reason });
        s.leave(code);
        roomStore.trackSocketLeave(code, s.id);
        s.data.roomCode = null;
        s.data.role = null;
      }
    }
  }

  function pushRoomUpdates(code, snapshot) {
    const io = typeof ioRef === 'function' ? ioRef() : ioRef;
    if (!io) return;
    io.to(code).emit('room:members', { members: snapshot.members });
    io.to(code).emit('room:snapshot', snapshot);
  }

  async function updateSettings(code, actorUserId, patch) {
    const normalized = normalizeRoomCode(code);
    return roomStore.mutate(normalized, async (draft) => {
      ports.rooms.requireHost(draft, actorUserId);
      if (patch.name !== undefined) draft.name = patch.name.trim();
      if (patch.isPublic !== undefined) draft.isPublic = patch.isPublic;
      if (patch.whoCanAdd !== undefined) draft.settings.whoCanAdd = patch.whoCanAdd;
      if (patch.skipThresholdPct !== undefined) {
        draft.settings.skipThresholdPct = patch.skipThresholdPct;
      }

      const effects = [];
      if (ports?.community?.reconcileSkip) {
        await ports.community.reconcileSkip(draft, effects);
      }

      const snap = buildRoomSnapshot(draft, {
        ports,
        activeIds: roomStore.activeIds(normalized),
        serverNow: Date.now(),
        clientUrl: config.clientUrls?.[0] || '',
      });
      effects.push(() => pushRoomUpdates(normalized, snap));
      return { value: snap, effects };
    });
  }

  async function setMemberRole(code, actorUserId, targetUserId, role) {
    const normalized = normalizeRoomCode(code);
    const targetId = String(targetUserId);
    return roomStore.mutate(normalized, async (draft) => {
      ports.rooms.requireHost(draft, actorUserId);
      if (String(actorUserId) === targetId) {
        throw httpError(400, 'VALIDATION_ERROR', 'Use transfer to change host role');
      }
      const target = (draft.members || []).find((m) => String(m.userId) === targetId);
      if (!target) {
        throw httpError(404, 'NOT_FOUND', 'Member is not in this room');
      }
      target.role = role;

      const snap = buildRoomSnapshot(draft, {
        ports,
        activeIds: roomStore.activeIds(normalized),
        serverNow: Date.now(),
        clientUrl: config.clientUrls?.[0] || '',
      });

      const effects = [
        () => syncRoomSocketRoles(normalized, draft.members),
        () => pushRoomUpdates(normalized, snap),
      ];
      return { value: snap, effects };
    });
  }

  async function muteMember(code, actorUserId, targetUserId, muted) {
    const normalized = normalizeRoomCode(code);
    const targetId = String(targetUserId);
    return roomStore.mutate(normalized, async (draft) => {
      ports.rooms.requireDJ(draft, actorUserId);
      const target = (draft.members || []).find((m) => String(m.userId) === targetId);
      if (!target) {
        throw httpError(404, 'NOT_FOUND', 'Member is not in this room');
      }
      if (target.role === 'HOST') {
        throw httpError(403, 'FORBIDDEN', 'Cannot mute the room host');
      }
      target.muted = Boolean(muted);

      const snap = buildRoomSnapshot(draft, {
        ports,
        activeIds: roomStore.activeIds(normalized),
        serverNow: Date.now(),
        clientUrl: config.clientUrls?.[0] || '',
      });
      return {
        value: snap,
        effects: [() => pushRoomUpdates(normalized, snap)],
      };
    });
  }

  async function removeMember(code, actorUserId, targetUserId, { ban = false } = {}) {
    const normalized = normalizeRoomCode(code);
    const targetId = String(targetUserId);
    return roomStore.mutate(normalized, async (draft) => {
      if (ban) {
        ports.rooms.requireHost(draft, actorUserId);
      } else {
        ports.rooms.requireDJ(draft, actorUserId);
      }
      if (String(actorUserId) === targetId || String(draft.hostId) === targetId) {
        throw httpError(403, 'FORBIDDEN', 'Cannot remove the room host');
      }

      const idx = (draft.members || []).findIndex((m) => String(m.userId) === targetId);
      if (idx >= 0) {
        draft.members.splice(idx, 1);
      }
      if (ban && !(draft.bannedUserIds || []).includes(targetId)) {
        draft.bannedUserIds.push(targetId);
      }

      await evictUserSockets(
        normalized,
        targetId,
        ban ? 'room:banned' : 'room:kicked',
        ban ? 'Banned by host' : 'Removed from room'
      );

      const activeNow = roomStore.activeIds(normalized);
      const effects = [];
      if (activeNow.length === 0) {
        draft.emptySince = Date.now();
        if (typeof onRoomEmpty === 'function') {
          effects.push(() => onRoomEmpty(normalized));
        }
      }
      if (ports?.community?.reconcileSkip) {
        await ports.community.reconcileSkip(draft, effects);
      }

      const snap = buildRoomSnapshot(draft, {
        ports,
        activeIds: activeNow,
        serverNow: Date.now(),
        clientUrl: config.clientUrls?.[0] || '',
      });
      effects.push(() => pushRoomUpdates(normalized, snap));
      if (ports?.community?.onPresenceCommitted) {
        effects.push(() =>
          ports.community.onPresenceCommitted({
            code: normalized,
            activeUserIds: activeNow,
            at: Date.now(),
          })
        );
      }

      return { value: snap, effects };
    });
  }

  async function transferHost(code, actorUserId, targetUserId) {
    const normalized = normalizeRoomCode(code);
    const targetId = String(targetUserId);
    return roomStore.mutate(normalized, async (draft) => {
      const currentHost = ports.rooms.requireHost(draft, actorUserId);
      const nextHost = (draft.members || []).find((m) => String(m.userId) === targetId);
      if (!nextHost) {
        throw httpError(404, 'NOT_FOUND', 'Target user is not in this room');
      }
      if (String(currentHost.userId) === targetId) {
        throw httpError(400, 'VALIDATION_ERROR', 'You are already the host');
      }

      currentHost.role = 'DJ';
      nextHost.role = 'HOST';
      draft.hostId = targetId;

      const snap = buildRoomSnapshot(draft, {
        ports,
        activeIds: roomStore.activeIds(normalized),
        serverNow: Date.now(),
        clientUrl: config.clientUrls?.[0] || '',
      });

      return {
        value: snap,
        effects: [
          () => syncRoomSocketRoles(normalized, draft.members),
          () => pushRoomUpdates(normalized, snap),
        ],
      };
    });
  }

  async function adminListRooms({ page = 1, limit = 20, search = '' } = {}) {
    const filter = {};
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { code: { $regex: escaped, $options: 'i' } },
      ];
    }
    const all = await Room.find(filter).sort({ createdAtMs: -1 }).lean();
    const total = all.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const items = all.slice((safePage - 1) * limit, safePage * limit).map((r) => ({
      code: r.code,
      name: r.name,
      isPublic: Boolean(r.isPublic),
      status: r.status || 'ACTIVE',
      hostId: String(r.hostId),
      activeCount: roomStore.activeIds(r.code).length,
      memberCount: Array.isArray(r.members) ? r.members.length : 0,
      createdAtMs: r.createdAtMs || 0,
    }));
    return { items, page: safePage, limit, total, totalPages };
  }

  async function adminCloseRoom(code) {
    const normalized = normalizeRoomCode(code);
    return roomStore.mutate(normalized, async (draft) => {
      draft.status = 'CLOSED';
      const io = typeof ioRef === 'function' ? ioRef() : ioRef;
      const effects = [];
      if (io && typeof io.in === 'function') {
        effects.push(async () => {
          const sockets = await io.in(normalized).fetchSockets();
          for (const s of sockets) {
            s.emit('room:closed', { code: normalized, reason: 'Closed by administrator' });
            s.leave(normalized);
            roomStore.trackSocketLeave(normalized, s.id);
            s.data.roomCode = null;
            s.data.role = null;
          }
        });
      }
      return { value: { code: normalized, status: 'CLOSED' }, effects };
    });
  }

  async function adminListUsers({ page = 1, limit = 20, search = '' } = {}) {
    const filter = {};
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }
    const all = await User.find(filter).sort({ createdAt: -1 }).lean();
    const total = all.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const items = all.slice((safePage - 1) * limit, safePage * limit).map((u) => ({
      id: String(u._id),
      name: u.name,
      email: u.email,
      role: u.role,
      isBanned: Boolean(u.isBanned),
      banReason: u.banReason || '',
    }));
    return { items, page: safePage, limit, total, totalPages };
  }

  async function adminSetUserBan(targetUserId, actorUserId, { isBanned, banReason }) {
    if (String(targetUserId) === String(actorUserId)) {
      throw httpError(400, 'VALIDATION_ERROR', 'Cannot ban your own admin account');
    }
    const user = await User.findById(targetUserId);
    if (!user) {
      throw httpError(404, 'NOT_FOUND', 'User not found');
    }
    user.isBanned = Boolean(isBanned);
    user.banReason = isBanned ? banReason || '' : '';
    await user.save();

    if (user.isBanned) {
      const io = typeof ioRef === 'function' ? ioRef() : ioRef;
      if (io && typeof io.fetchSockets === 'function') {
        const sockets = await io.fetchSockets();
        for (const s of sockets) {
          if (String(s.data?.userId) === String(targetUserId)) {
            s.emit('auth:revoked', { code: 'FORBIDDEN', message: 'Account is suspended' });
            s.disconnect(true);
          }
        }
      }
    }

    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      isBanned: Boolean(user.isBanned),
      banReason: user.banReason || '',
    };
  }

  return {
    createRoom,
    listPublicRooms,
    listRecentRooms,
    getRoomSnapshot,
    recordRecentRoom,
    updateSettings,
    setMemberRole,
    muteMember,
    removeMember,
    transferHost,
    adminListRooms,
    adminCloseRoom,
    adminListUsers,
    adminSetUserBan,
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

  router.patch(
    '/rooms/:code/settings',
    requireAuth,
    validateBody(updateRoomSettingsSchema),
    asyncHandler(async (req, res) => {
      const snapshot = await roomService.updateSettings(req.params.code, req.user.userId, req.body);
      return ok(res, snapshot, 'Room settings updated');
    })
  );

  router.patch(
    '/rooms/:code/members/:userId/role',
    requireAuth,
    validateBody(updateMemberRoleSchema),
    asyncHandler(async (req, res) => {
      const snapshot = await roomService.setMemberRole(
        req.params.code,
        req.user.userId,
        req.params.userId,
        req.body.role
      );
      return ok(res, snapshot, 'Member role updated');
    })
  );

  router.patch(
    '/rooms/:code/members/:userId/mute',
    requireAuth,
    validateBody(muteMemberSchema),
    asyncHandler(async (req, res) => {
      const snapshot = await roomService.muteMember(
        req.params.code,
        req.user.userId,
        req.params.userId,
        req.body.muted
      );
      return ok(res, snapshot, 'Member mute state updated');
    })
  );

  router.post(
    '/rooms/:code/members/:userId/kick',
    requireAuth,
    asyncHandler(async (req, res) => {
      const snapshot = await roomService.removeMember(
        req.params.code,
        req.user.userId,
        req.params.userId,
        { ban: false }
      );
      return ok(res, snapshot, 'Member removed');
    })
  );

  router.post(
    '/rooms/:code/members/:userId/ban',
    requireAuth,
    asyncHandler(async (req, res) => {
      const snapshot = await roomService.removeMember(
        req.params.code,
        req.user.userId,
        req.params.userId,
        { ban: true }
      );
      return ok(res, snapshot, 'Member banned');
    })
  );

  router.post(
    '/rooms/:code/transfer',
    requireAuth,
    asyncHandler(async (req, res) => {
      const targetUserId = req.body?.userId;
      if (!targetUserId || typeof targetUserId !== 'string') {
        throw httpError(400, 'VALIDATION_ERROR', 'Target userId is required');
      }
      const snapshot = await roomService.transferHost(
        req.params.code,
        req.user.userId,
        targetUserId
      );
      return ok(res, snapshot, 'Host transferred');
    })
  );

  router.get(
    '/admin/rooms',
    requireAuth,
    requireAdmin,
    validateQuery(listPublicRoomsQuerySchema),
    asyncHandler(async (req, res) => {
      const result = await roomService.adminListRooms(req.validatedQuery);
      return ok(res, result);
    })
  );

  router.post(
    '/admin/rooms/:code/close',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await roomService.adminCloseRoom(req.params.code);
      return ok(res, result, 'Room closed');
    })
  );

  router.get(
    '/admin/users',
    requireAuth,
    requireAdmin,
    validateQuery(listPublicRoomsQuerySchema),
    asyncHandler(async (req, res) => {
      const result = await roomService.adminListUsers(req.validatedQuery);
      return ok(res, result);
    })
  );

  router.patch(
    '/admin/users/:userId/ban',
    requireAuth,
    requireAdmin,
    validateBody(adminBanUserSchema),
    asyncHandler(async (req, res) => {
      const result = await roomService.adminSetUserBan(
        req.params.userId,
        req.user.userId,
        req.body
      );
      return ok(res, result, req.body.isBanned ? 'User suspended' : 'User reinstated');
    })
  );
}
