import bcrypt from 'bcrypt';
import { createAuthGuards } from '../../app/security.js';
import { compileRoomModels, roomFields } from './models.js';
import { createAuthService, registerAuthRoutes } from './auth.js';
import {
  disconnectSocketsByJti,
  registerSocketSessionHandlers,
  requireDJ,
  requireHost,
  requireMember,
} from './membership.js';
import { createRoomService, registerRoomRoutes } from './rooms.js';

export { roomFields };

const DEMO_USERS = [
  {
    name: 'Admin User',
    email: 'admin@jamsync.local',
    passwordEnvKey: 'SEED_ADMIN_PASSWORD',
    defaultPassword: 'AdminUser!2026',
    role: 'ADMIN',
  },
  {
    name: 'Host User',
    email: 'host@jamsync.local',
    passwordEnvKey: 'SEED_HOST_PASSWORD',
    defaultPassword: 'HostUser!2026',
    role: 'USER',
  },
  {
    name: 'DJ User',
    email: 'dj@jamsync.local',
    passwordEnvKey: 'SEED_DJ_PASSWORD',
    defaultPassword: 'DjUser!2026',
    role: 'USER',
  },
  {
    name: 'Listener User',
    email: 'listener@jamsync.local',
    passwordEnvKey: 'SEED_LISTENER_PASSWORD',
    defaultPassword: 'Listener!2026',
    role: 'USER',
  },
];

export function createFeature(ctx) {
  const { User, RevokedToken } = compileRoomModels(ctx.mongoose);
  ctx.models.User = User;
  ctx.models.RevokedToken = RevokedToken;

  const userStore = {
    findById: (id) => User.findById(id),
  };

  const tokenRevocationStore = {
    async isRevoked(jti) {
      const hit = await RevokedToken.exists({ jti });
      return Boolean(hit);
    },
  };

  const authGuards = createAuthGuards({
    config: ctx.config,
    userStore,
    tokenRevocationStore,
  });
  ctx.authGuards = authGuards;

  let boundIo = null;

  const authService = createAuthService({
    User,
    RevokedToken,
    config: ctx.config,
    onTokenRevoked: async (jti) => {
      await disconnectSocketsByJti(boundIo, jti);
    },
  });

  const ports = {
    mutate: (code, fn) => ctx.roomStore.mutate(code, fn),
    read: (code) => ctx.roomStore.read(code),
    activeIds: (code) => ctx.roomStore.activeIds(code),
    requireMember,
    requireDJ,
    requireHost,
    requireAuth: authGuards.requireAuth,
    authenticateToken: authGuards.authenticateToken,
  };

  const emptyTimers = new Map();
  const emptyRoomTimeoutMs = ctx.emptyRoomTimeoutMs ?? 10 * 60 * 1000;

  function cancelEmptyTimer(code) {
    const timer = emptyTimers.get(code);
    if (timer) {
      clearTimeout(timer);
      emptyTimers.delete(code);
    }
  }

  function scheduleEmptyTimer(code) {
    cancelEmptyTimer(code);
    const timer = setTimeout(async () => {
      emptyTimers.delete(code);
      try {
        await ctx.roomStore.mutate(code, (draft) => {
          if (ctx.roomStore.activeIds(code).length === 0 && draft.emptySince !== null) {
            draft.status = 'CLOSED';
          }
        });
      } catch {
        // Room already deleted or closed
      }
    }, emptyRoomTimeoutMs);
    timer.unref?.();
    emptyTimers.set(code, timer);
  }

  const roomService = createRoomService({
    Room: ctx.models.Room,
    User,
    roomStore: ctx.roomStore,
    ports: ctx.ports,
    config: ctx.config,
    ioRef: () => boundIo,
    onRoomEmpty: scheduleEmptyTimer,
  });

  function register({ router, io }) {
    boundIo = io;
    registerAuthRoutes({
      router,
      authService,
      requireAuth: authGuards.requireAuth,
      authLimiter: ctx.security?.authLimiter,
    });
    registerRoomRoutes({
      router,
      roomService,
      requireAuth: authGuards.requireAuth,
    });
    registerSocketSessionHandlers({
      io,
      roomStore: ctx.roomStore,
      ports: ctx.ports,
      config: ctx.config,
      recordRecentRoom: roomService.recordRecentRoom,
      onRoomEmpty: scheduleEmptyTimer,
      onRoomActive: cancelEmptyTimer,
    });
  }

  async function seed() {
    const seededUsers = [];
    for (const demo of DEMO_USERS) {
      let user = await User.findOne({ email: demo.email });
      if (!user) {
        const plainPassword = process.env[demo.passwordEnvKey] || demo.defaultPassword;
        const passwordHash = await bcrypt.hash(plainPassword, 10);
        user = await User.create({
          name: demo.name,
          email: demo.email,
          passwordHash,
          role: demo.role,
        });
      }
      seededUsers.push({
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
      });
    }

    const hostUser = seededUsers.find((u) => u.email === 'host@jamsync.local');
    const djUser = seededUsers.find((u) => u.email === 'dj@jamsync.local');
    const listenerUser = seededUsers.find((u) => u.email === 'listener@jamsync.local');

    let demoRoom = await ctx.models.Room.findOne({ code: 'LOUNGE' });
    if (!demoRoom && hostUser) {
      const now = Date.now();
      const members = [
        { userId: hostUser.id, name: hostUser.name, role: 'HOST', joinedAt: now, muted: false },
      ];
      if (djUser) {
        members.push({ userId: djUser.id, name: djUser.name, role: 'DJ', joinedAt: now + 1, muted: false });
      }
      if (listenerUser) {
        members.push({ userId: listenerUser.id, name: listenerUser.name, role: 'LISTENER', joinedAt: now + 2, muted: false });
      }
      demoRoom = await ctx.models.Room.create({
        code: 'LOUNGE',
        name: 'JamSync Demo Lounge',
        coverUrl: '',
        isPublic: true,
        status: 'ACTIVE',
        hostId: hostUser.id,
        settings: { whoCanAdd: 'EVERYONE', skipThresholdPct: 60 },
        members,
        bannedUserIds: [],
        emptySince: null,
        createdAtMs: now,
      });
    }

    return {
      users: seededUsers,
      room: demoRoom ? { code: demoRoom.code, name: demoRoom.name } : null,
    };
  }

  return {
    register,
    ports,
    seed,
  };
}
