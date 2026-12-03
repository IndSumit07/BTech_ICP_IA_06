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

  const roomService = createRoomService({
    Room: ctx.models.Room,
    User,
    roomStore: ctx.roomStore,
    ports: ctx.ports,
    config: ctx.config,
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
      seededUsers.push({ id: String(user._id), email: user.email, role: user.role });
    }
    return { users: seededUsers };
  }

  return {
    register,
    ports,
    seed,
  };
}
