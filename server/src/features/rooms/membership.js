import { httpError } from '../../app/security.js';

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

export function registerSocketSessionHandlers({ io, roomStore }) {
  if (!io) return;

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
            user: user
              ? { id: user.userId, name: user.name, role: user.role }
              : null,
          },
        });
      }
    });

    socket.on('disconnect', () => {
      roomStore.trackSocketLeave(null, socket.id);
    });
  });
}
