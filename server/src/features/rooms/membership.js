import { httpError, normalizeError } from '../../app/security.js';
import { normalizeRoomCode } from '../../app/roomStore.js';
import { buildRoomSnapshot } from './rooms.js';

export function requireMember(draft, userId) {
  const uid = String(userId);
  const member = (draft.members || []).find((m) => String(m.userId) === uid);
  if (!member) {
    throw httpError(403, 'FORBIDDEN', 'Join the room before performing this action');
  }
  return member;
}

export function requireDJ(draft, userId) {
  const member = requireMember(draft, userId);
  if (!['HOST', 'DJ'].includes(member.role)) {
    throw httpError(403, 'FORBIDDEN', 'DJ or host permissions required');
  }
  return member;
}

export function requireHost(draft, userId) {
  const member = requireMember(draft, userId);
  if (member.role !== 'HOST') {
    throw httpError(403, 'FORBIDDEN', 'Host permissions required');
  }
  return member;
}

export async function disconnectSocketsByJti(io, jti) {
  if (!io || !jti) return 0;
  const sockets = await io.fetchSockets();
  let count = 0;
  for (const socket of sockets) {
    if (socket.data?.jti === jti) {
      socket.emit('auth:revoked', { code: 'TOKEN_REVOKED', message: 'Session ended' });
      socket.disconnect(true);
      count++;
    }
  }
  return count;
}

function toMemberViews(members = []) {
  return members.map((m) => ({
    userId: String(m.userId),
    name: m.name,
    role: m.role,
    joinedAt: m.joinedAt,
    muted: Boolean(m.muted),
  }));
}

export function registerSocketSessionHandlers({
  io,
  roomStore,
  ports,
  config,
  recordRecentRoom,
  onRoomEmpty,
  onRoomActive,
}) {
  if (!io) return;

  async function leaveCurrentRoom(socket) {
    const prevCode = socket.data?.roomCode;
    const user = socket.data?.user;
    if (!prevCode || !user) return null;

    const uid = String(user.userId);
    socket.leave(prevCode);
    roomStore.trackSocketLeave(prevCode, socket.id);
    socket.data.roomCode = null;
    socket.data.role = null;

    const remainingActive = roomStore.activeIds(prevCode);
    if (remainingActive.includes(uid)) {
      return { code: prevCode, left: false };
    }

    try {
      await roomStore.mutate(prevCode, async (draft) => {
        const effects = [];
        const idx = (draft.members || []).findIndex((m) => String(m.userId) === uid);
        let hostChanged = false;
        if (idx >= 0) {
          const [removed] = draft.members.splice(idx, 1);
          if (removed?.role === 'HOST' && draft.members.length > 0) {
            const sorted = [...draft.members].sort((a, b) => {
              const rankA = a.role === 'DJ' ? 0 : 1;
              const rankB = b.role === 'DJ' ? 0 : 1;
              return rankA - rankB || (a.joinedAt ?? 0) - (b.joinedAt ?? 0);
            });
            const successor = sorted[0];
            successor.role = 'HOST';
            draft.hostId = String(successor.userId);
            hostChanged = true;
          }
        }

        const activeNow = roomStore.activeIds(prevCode);
        if (activeNow.length === 0) {
          draft.emptySince = Date.now();
          if (typeof onRoomEmpty === 'function') {
            effects.push(() => onRoomEmpty(prevCode));
          }
        }

        if (ports?.community?.reconcileSkip) {
          await ports.community.reconcileSkip(draft, effects);
        }

        const memberViews = toMemberViews(draft.members);
        const at = Date.now();
        effects.push(async () => {
          if (hostChanged) {
            const sockets = await io.in(prevCode).fetchSockets();
            for (const s of sockets) {
              if (String(s.data?.userId) === String(draft.hostId)) {
                s.data.role = 'HOST';
              }
            }
            const snap = buildRoomSnapshot(draft, {
              ports,
              activeIds: activeNow,
              serverNow: at,
              clientUrl: config?.clientUrls?.[0] || '',
            });
            io.to(prevCode).emit('room:snapshot', snap);
          }
          io.to(prevCode).emit('room:members', { members: memberViews });
        });
        if (ports?.community?.onPresenceCommitted) {
          effects.push(() =>
            ports.community.onPresenceCommitted({
              code: prevCode,
              activeUserIds: activeNow,
              at,
            })
          );
        }

        return { value: { code: prevCode, members: memberViews }, effects };
      });
    } catch (err) {
      if (err?.status !== 404) {
        throw err;
      }
    }

    return { code: prevCode, left: true };
  }

  io.on('connection', (socket) => {
    const user = socket.data?.user;
    if (user) {
      socket.emit('auth:ready', {
        user: {
          id: user.userId,
          name: user.name,
          role: user.role,
        },
        serverNow: Date.now(),
      });
    }

    socket.on('auth:whoami', (_payload, ack) => {
      if (typeof ack === 'function') {
        ack({
          success: true,
          data: {
            user: user ? { id: user.userId, name: user.name, role: user.role } : null,
          },
        });
      }
    });

    socket.on('room:join', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        if (!user) {
          throw httpError(401, 'UNAUTHORIZED', 'Sign in before joining a room');
        }
        const code = normalizeRoomCode(payload?.code);
        if (!code) {
          throw httpError(400, 'VALIDATION_ERROR', 'Room code is required');
        }

        if (socket.data?.roomCode && socket.data.roomCode !== code) {
          await leaveCurrentRoom(socket);
        }

        const uid = String(user.userId);
        let joinedRoom = null;

        const snapshot = await roomStore.mutate(code, async (draft) => {
          if (draft.status === 'CLOSED') {
            throw httpError(404, 'NOT_FOUND', 'Room has closed');
          }
          if ((draft.bannedUserIds || []).includes(uid)) {
            throw httpError(403, 'FORBIDDEN', 'You are banned from this room');
          }

          const now = Date.now();
          let member = (draft.members || []).find((m) => String(m.userId) === uid);
          if (!member) {
            member = {
              userId: uid,
              name: user.name,
              role: String(draft.hostId) === uid ? 'HOST' : 'LISTENER',
              joinedAt: now,
              muted: false,
            };
            draft.members.push(member);
          }

          draft.emptySince = null;
          roomStore.trackSocketJoin(code, socket.id, uid);
          socket.join(code);
          socket.data.roomCode = code;
          socket.data.role = member.role;
          joinedRoom = { code: draft.code, name: draft.name };

          const effects = [];
          if (typeof onRoomActive === 'function') {
            effects.push(() => onRoomActive(code));
          }
          if (ports?.community?.reconcileSkip) {
            await ports.community.reconcileSkip(draft, effects);
          }

          const activeIds = roomStore.activeIds(code);
          const snap = buildRoomSnapshot(draft, {
            ports,
            activeIds,
            serverNow: now,
            clientUrl: config?.clientUrls?.[0] || '',
          });

          effects.push(() => {
            io.to(code).emit('room:members', { members: snap.members });
            socket.emit('room:snapshot', snap);
          });
          if (ports?.community?.onPresenceCommitted) {
            effects.push(() =>
              ports.community.onPresenceCommitted({
                code,
                activeUserIds: activeIds,
                at: now,
              })
            );
          }

          return { value: snap, effects };
        });

        if (typeof recordRecentRoom === 'function' && joinedRoom) {
          await recordRecentRoom(uid, joinedRoom);
        }

        reply({ success: true, data: snapshot });
      } catch (err) {
        const normalized = normalizeError(err);
        reply({
          success: false,
          error: {
            code: normalized.code,
            message: normalized.message,
          },
        });
      }
    });

    socket.on('room:leave', async (_payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const result = await leaveCurrentRoom(socket);
        reply({ success: true, data: result || { left: false } });
      } catch (err) {
        const normalized = normalizeError(err);
        reply({
          success: false,
          error: {
            code: normalized.code,
            message: normalized.message,
          },
        });
      }
    });

    socket.on('disconnect', async () => {
      try {
        await leaveCurrentRoom(socket);
      } catch {
        roomStore.trackSocketLeave(null, socket.id);
      }
    });
  });
}
