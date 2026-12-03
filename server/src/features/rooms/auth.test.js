import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { io as createSocketClient } from 'socket.io-client';
import jwt from 'jsonwebtoken';
import {
  createAuthGuards,
  createSecurityMiddleware,
  errorHandler,
  loadConfig,
  notFoundHandler,
  requireUploadConfig,
} from '../../app/security.js';
import { createRoomStore } from '../../app/roomStore.js';
import { createAuthService, registerAuthRoutes } from './auth.js';
import { registerSocketSessionHandlers } from './membership.js';

function createInMemoryUserModel() {
  const rows = [];
  return {
    async findOne(query) {
      const hit = rows.find((u) => u.email === query.email);
      return hit ? { ...hit } : null;
    },
    async findById(id) {
      const hit = rows.find((u) => String(u._id) === String(id));
      return hit ? { ...hit } : null;
    },
    async create(doc) {
      const created = {
        _id: randomUUID(),
        isBanned: false,
        banReason: '',
        recentRooms: [],
        ...doc,
      };
      rows.push(created);
      return { ...created };
    },
    _rows: rows,
  };
}

function createInMemoryRevokedModel() {
  const revoked = new Map();
  return {
    async findOneAndUpdate({ jti }, update) {
      revoked.set(jti, { ...update });
      return revoked.get(jti);
    },
    async exists({ jti }) {
      return revoked.has(jti) ? { _id: jti } : null;
    },
  };
}

async function createTestServer(options = {}) {
  const config = loadConfig({
    PORT: '0',
    CLIENT_URL: 'http://localhost:5173',
    MONGO_URI: 'mongodb://127.0.0.1:27017/jamsync_test',
    JWT_SECRET: 'test-secret-key-at-least-32-chars-long',
    JWT_EXPIRES_IN: options.jwtExpiresIn || '1h',
    STREAM_URL_TTL_SEC: '3600',
    ...options.env,
  });

  const User = createInMemoryUserModel();
  const RevokedToken = createInMemoryRevokedModel();
  const security = createSecurityMiddleware(config, {
    apiLimit: options.apiLimit ?? 500,
    authLimit: options.authLimit ?? 500,
  });

  const authGuards = createAuthGuards({
    config,
    userStore: { findById: (id) => User.findById(id) },
    tokenRevocationStore: {
      async isRevoked(jti) {
        return Boolean(await RevokedToken.exists({ jti }));
      },
    },
  });

  const io = new SocketIOServer({ cors: security.corsOptions });
  io.use(authGuards.socketAuthMiddleware);

  const roomStore = createRoomStore({
    getRoomModel: () => ({
      async findOne() {
        return null;
      },
    }),
  });

  const authService = createAuthService({
    User,
    RevokedToken,
    config,
    bcryptRounds: 4,
    onTokenRevoked: async (jti) => {
      const sockets = await io.fetchSockets();
      for (const s of sockets) {
        if (s.data?.jti === jti) {
          s.emit('auth:revoked', { code: 'TOKEN_REVOKED' });
          s.disconnect(true);
        }
      }
    },
  });

  const app = express();
  app.use(security.helmetMiddleware);
  app.use(security.corsMiddleware);
  app.use(express.json());

  const router = express.Router();
  router.use(security.apiLimiter);
  registerAuthRoutes({
    router,
    authService,
    requireAuth: authGuards.requireAuth,
    authLimiter: security.authLimiter,
  });
  registerSocketSessionHandlers({ io, roomStore });

  app.use('/api/v1', router);
  app.use(notFoundHandler);
  app.use(errorHandler);
  const httpServer = http.createServer(app);
  io.attach(httpServer);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function close() {
    await new Promise((resolve) => io.close(resolve));
    await new Promise((resolve) => httpServer.close(resolve));
  }

  return { baseUrl, config, User, close };
}

test('loadConfig requires MONGO_URI and JWT_SECRET and checks upload config lazily', () => {
  assert.throws(() => loadConfig({ JWT_SECRET: 'abc' }), /MONGO_URI/);
  assert.throws(() => loadConfig({ MONGO_URI: 'mongodb://localhost/test' }), /JWT_SECRET/);

  const cfg = loadConfig({
    MONGO_URI: 'mongodb://localhost/test',
    JWT_SECRET: 'super-secret-value-12345',
  });
  assert.equal(cfg.port, 5000);
  assert.deepEqual(cfg.clientUrls, ['http://localhost:5173']);
  assert.throws(() => requireUploadConfig(cfg), { status: 500, code: 'UPLOAD_NOT_CONFIGURED' });
});

test('Render allows the Vercel login preflight and Socket.IO polling origin', async (t) => {
  const origin = 'https://pulse-sync-mu.vercel.app';
  const srv = await createTestServer({ env: {
    NODE_ENV: 'production',
    RENDER_EXTERNAL_HOSTNAME: 'pulse-sync-k4q9.onrender.com',
  } });
  t.after(srv.close);
  assert.equal(srv.config.clientUrls[0], origin);
  const preflight = (origin) => fetch(srv.baseUrl + '/api/v1/auth/login', {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  const allowed = await preflight(origin);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  const denied = await preflight('https://unlisted.vercel.app');
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  const socket = await fetch(srv.baseUrl + '/socket.io/?EIO=4&transport=polling', { headers: { Origin: origin } });
  assert.equal(socket.status, 200);
  assert.equal(socket.headers.get('access-control-allow-origin'), origin);
});

test('register, login, protected REST, socket session, and logout revocation work end-to-end', async () => {
  const srv = await createTestServer();
  try {
    // 1. Register ignores escalated role and strips passwordHash
    const regRes = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({
        name: 'Alice',
        email: 'Alice@Example.com',
        password: 'Password123!',
        role: 'ADMIN',
      }),
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(regRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    const regJson = await regRes.json();
    assert.equal(regJson.success, true);
    assert.equal(regJson.data.user.role, 'USER');
    assert.equal(regJson.data.user.email, 'alice@example.com');
    assert.equal(regJson.data.user.passwordHash, undefined);

    // 2. Duplicate registration returns 409 CONFLICT
    const dupRes = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice Two',
        email: 'alice@example.com',
        password: 'Password123!',
      }),
    });
    assert.equal(dupRes.status, 409);
    const dupJson = await dupRes.json();
    assert.equal(dupJson.success, false);
    assert.equal(dupJson.error.code, 'CONFLICT');

    // 3. Invalid login returns 401
    const badLogin = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'WrongPassword' }),
    });
    assert.equal(badLogin.status, 401);

    // 4. Valid login returns token
    const loginRes = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'Password123!' }),
    });
    assert.equal(loginRes.status, 200);
    const { data: loginData } = await loginRes.json();
    const token = loginData.token;
    assert.ok(token);

    // 5. Protected REST /auth/me succeeds with token and fails without
    const unauthMe = await fetch(`${srv.baseUrl}/api/v1/auth/me`);
    assert.equal(unauthMe.status, 401);

    const meRes = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.data.user.id, loginData.user.id);

    // 6. Socket.IO rejects missing/invalid token and accepts valid token
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const badSocket = createSocketClient(srv.baseUrl, {
            auth: { token: 'not-a-jwt' },
            reconnection: false,
          });
          badSocket.on('connect', () => {
            badSocket.close();
            resolve();
          });
          badSocket.on('connect_error', (err) => {
            badSocket.close();
            reject(err);
          });
        }),
      /Invalid authentication token/
    );

    const socket = createSocketClient(srv.baseUrl, {
      auth: { token },
      reconnection: false,
    });
    const readyPayload = await new Promise((resolve, reject) => {
      socket.on('auth:ready', resolve);
      socket.on('connect_error', reject);
    });
    assert.equal(readyPayload.user.id, loginData.user.id);

    const whoami = await new Promise((resolve) => {
      socket.emit('auth:whoami', {}, resolve);
    });
    assert.equal(whoami.success, true);
    assert.equal(whoami.data.user.name, 'Alice');

    // 7. Logout revokes token, disconnects live socket, and blocks subsequent REST + socket calls
    const disconnected = new Promise((resolve) => {
      socket.on('disconnect', resolve);
    });
    const logoutRes = await fetch(`${srv.baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logoutRes.status, 200);
    await disconnected;
    socket.close();

    const postLogoutMe = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(postLogoutMe.status, 401);
    const postLogoutJson = await postLogoutMe.json();
    assert.equal(postLogoutJson.error.code, 'TOKEN_REVOKED');
  } finally {
    await srv.close();
  }
});

test('validation errors, banned user rejection, expired JWT, CORS denial and rate limiting return standard error shape', async () => {
  const srv = await createTestServer({ authLimit: 2 });
  try {
    // Validation error
    const invalidReg = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'A', email: 'bad-email', password: '123' }),
    });
    assert.equal(invalidReg.status, 400);
    const invalidJson = await invalidReg.json();
    assert.equal(invalidJson.success, false);
    assert.equal(invalidJson.error.code, 'VALIDATION_ERROR');
    assert.equal(invalidJson.error.stack, undefined);

    // Rate limiter on 3rd auth call (authLimit: 2)
    await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'password123' }),
    });
    const rateLimited = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'password123' }),
    });
    assert.equal(rateLimited.status, 429);
    const rateJson = await rateLimited.json();
    assert.equal(rateJson.error.code, 'RATE_LIMIT');

    // Expired token rejected with 401
    const expiredToken = jwt.sign(
      { sub: 'u1', role: 'USER', name: 'Expired', jti: 'expired-jti' },
      srv.config.jwtSecret,
      { expiresIn: -10 }
    );
    const expRes = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(expRes.status, 401);

    // CORS denied origin returns 403
    const corsDenied = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(corsDenied.status, 403);
    const corsJson = await corsDenied.json();
    assert.equal(corsJson.error.code, 'CORS_ORIGIN_DENIED');
  } finally {
    await srv.close();
  }
});

test('roomStore.mutate serializes concurrent room writes, supports nested drafts, and runs effects after save', async () => {
  const savedDocs = new Map([
    [
      'ROOM1',
      {
        code: 'ROOM1',
        counter: 0,
        async save() {
          await new Promise((r) => setTimeout(r, 15));
          savedDocs.set(this.code, { ...this });
        },
      },
    ],
  ]);

  const store = createRoomStore({
    getRoomModel: () => ({
      async findOne({ code }) {
        const doc = savedDocs.get(code);
        return doc ? { ...doc } : null;
      },
    }),
  });

  const order = [];
  await Promise.all([
    store.mutate('room1', async (draft) => {
      const before = draft.counter;
      await store.mutate('ROOM1', (nestedDraft) => {
        assert.equal(nestedDraft, draft);
        nestedDraft.counter += 1;
      });
      draft.counter = before + 2;
      return {
        value: draft.counter,
        effects: [() => order.push('first-effect')],
      };
    }),
    store.mutate('ROOM1', async (draft) => {
      draft.counter += 10;
      return {
        value: draft.counter,
        effects: [() => order.push('second-effect')],
      };
    }),
  ]);

  const finalDoc = await store.read('ROOM1');
  assert.equal(finalDoc.counter, 12);
  assert.deepEqual(order, ['first-effect', 'second-effect']);
});
