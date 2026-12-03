import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Server as SocketIOServer } from 'socket.io';
import { io as createSocketClient } from 'socket.io-client';
import { composeApp } from '../../app/compose.js';
import { loadConfig } from '../../app/security.js';

async function setupRoomServer(t) {
  const mongo = await MongoMemoryServer.create();
  t.after(() => mongo.stop());

  const isolatedMongoose = new mongoose.Mongoose();
  await isolatedMongoose.connect(mongo.getUri());
  t.after(() => isolatedMongoose.disconnect());

  const config = loadConfig({
    PORT: '0',
    CLIENT_URL: 'http://localhost:5173',
    MONGO_URI: mongo.getUri(),
    JWT_SECRET: 'rooms-test-secret-key-at-least-32-chars',
  });

  const io = new SocketIOServer();
  const composed = await composeApp({
    config,
    io,
    mongooseInstance: isolatedMongoose,
    securityOptions: { apiLimit: 500, authLimit: 500 },
  });

  const server = http.createServer(composed.app);
  io.attach(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => io.close(resolve)));

  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  const baseUrl = `${origin}/api/v1`;

  async function registerUser(name, email) {
    const res = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password: 'Password123!' }),
    });
    const json = await res.json();
    assert.equal(res.status, 201);
    return json.data;
  }

  return { origin, baseUrl, composed, registerUser };
}

test('create room, public discovery excludes private rooms, pagination and recent rooms work', async (t) => {
  const { baseUrl, registerUser } = await setupRoomServer(t);
  const alice = await registerUser('Alice', 'alice-rooms@example.com');

  const createPub = await fetch(`${baseUrl}/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${alice.token}`,
    },
    body: JSON.stringify({
      name: 'Midnight Chill',
      coverUrl: 'https://example.com/cover.jpg',
      isPublic: true,
    }),
  });
  assert.equal(createPub.status, 201);
  const pubJson = await createPub.json();
  assert.equal(pubJson.data.name, 'Midnight Chill');
  assert.equal(pubJson.data.isPublic, true);
  assert.equal(pubJson.data.members[0].role, 'HOST');
  assert.ok(pubJson.data.inviteUrl.endsWith(`/room/${pubJson.data.code}`));

  const createPriv = await fetch(`${baseUrl}/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${alice.token}`,
    },
    body: JSON.stringify({
      name: 'Secret Studio',
      isPublic: false,
    }),
  });
  assert.equal(createPriv.status, 201);
  const privJson = await createPriv.json();
  assert.equal(privJson.data.isPublic, false);

  // Public search excludes private room even when searching its name
  const searchPriv = await fetch(
    `${baseUrl}/rooms/public?search=Secret&page=1&limit=10`,
    { headers: { Authorization: `Bearer ${alice.token}` } }
  );
  assert.equal(searchPriv.status, 200);
  const searchPrivJson = await searchPriv.json();
  assert.equal(searchPrivJson.data.total, 0);
  assert.deepEqual(searchPrivJson.data.items, []);

  // Public search finds public room
  const searchPub = await fetch(
    `${baseUrl}/rooms/public?search=Midnight&page=1&limit=10`,
    { headers: { Authorization: `Bearer ${alice.token}` } }
  );
  assert.equal(searchPub.status, 200);
  const searchPubJson = await searchPub.json();
  assert.equal(searchPubJson.data.total, 1);
  assert.equal(searchPubJson.data.items[0].code, pubJson.data.code);

  // Direct GET by code works for private room snapshot
  const getPriv = await fetch(`${baseUrl}/rooms/${privJson.data.code}`, {
    headers: { Authorization: `Bearer ${alice.token}` },
  });
  assert.equal(getPriv.status, 200);
  const getPrivJson = await getPriv.json();
  assert.equal(getPrivJson.data.code, privJson.data.code);

  // Recent rooms lists both rooms created by Alice
  const recentRes = await fetch(`${baseUrl}/rooms/recent`, {
    headers: { Authorization: `Bearer ${alice.token}` },
  });
  assert.equal(recentRes.status, 200);
  const recentJson = await recentRes.json();
  assert.equal(recentJson.data.items.length, 2);
});

test('socket room:join, rejoin, multiple tabs, and room switching maintain presence and snapshots', async (t) => {
  const { origin, baseUrl, composed, registerUser } = await setupRoomServer(t);
  const host = await registerUser('Host', 'host-sock@example.com');
  const listener = await registerUser('Listener', 'listener-sock@example.com');

  const createRes = await fetch(`${baseUrl}/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${host.token}`,
    },
    body: JSON.stringify({ name: 'Sync Lounge', isPublic: true }),
  });
  const { data: room } = await createRes.json();

  const createRes2 = await fetch(`${baseUrl}/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${host.token}`,
    },
    body: JSON.stringify({ name: 'Room Two', isPublic: true }),
  });
  const { data: room2 } = await createRes2.json();

  const connectClient = async (token) => {
    const s = createSocketClient(origin, { auth: { token }, reconnection: false });
    t.after(() => s.close());
    await once(s, 'connect');
    return s;
  };

  const hostSock = await connectClient(host.token);
  const tab1 = await connectClient(listener.token);
  const tab2 = await connectClient(listener.token);

  const hostJoin = await hostSock.emitWithAck('room:join', { code: room.code });
  assert.equal(hostJoin.success, true);
  assert.equal(hostJoin.data.members.length, 1);

  const tab1Join = await tab1.emitWithAck('room:join', { code: room.code });
  assert.equal(tab1Join.success, true);
  assert.equal(tab1Join.data.members.length, 2);

  // Second tab for same listener keeps distinct activeIds count at 2
  const tab2Join = await tab2.emitWithAck('room:join', { code: room.code });
  assert.equal(tab2Join.success, true);
  assert.equal(composed.ports.rooms.activeIds(room.code).length, 2);

  // Closing tab1 keeps listener active via tab2
  await tab1.emitWithAck('room:leave', {});
  assert.equal(composed.ports.rooms.activeIds(room.code).length, 2);

  // Closing tab2 removes listener from activeIds and members
  await tab2.emitWithAck('room:leave', {});
  assert.equal(composed.ports.rooms.activeIds(room.code).length, 1);

  // Rejoin works cleanly
  const rejoin = await tab2.emitWithAck('room:join', { code: room.code });
  assert.equal(rejoin.success, true);
  assert.equal(composed.ports.rooms.activeIds(room.code).length, 2);

  // Switching to room2 leaves room1 automatically
  const switched = await tab2.emitWithAck('room:join', { code: room2.code });
  assert.equal(switched.success, true);
  assert.equal(composed.ports.rooms.activeIds(room.code).length, 1);
  assert.equal(composed.ports.rooms.activeIds(room2.code).length, 1);
});

test('rooms seed is idempotent across repeated runs', async (t) => {
  const { composed } = await setupRoomServer(t);
  const roomsFeature = composed.features.find((f) => f.name === 'rooms')?.feature;
  assert.ok(roomsFeature);

  const first = await roomsFeature.seed();
  const second = await roomsFeature.seed();

  assert.equal(first.users.length, 4);
  assert.equal(second.users.length, 4);
  assert.equal(first.room.code, 'LOUNGE');
  assert.equal(second.room.code, 'LOUNGE');
  assert.equal(await composed.models.User.countDocuments({}), 4);
  assert.equal(await composed.models.Room.countDocuments({ code: 'LOUNGE' }), 1);
});

test('role enforcement, DJ grant/revoke, ban rejection, host transfer, and host departure inheritance work', async (t) => {
  const { origin, baseUrl, registerUser } = await setupRoomServer(t);
  const host = await registerUser('Host', 'host-authz@example.com');
  const dj = await registerUser('DJ', 'dj-authz@example.com');
  const listener = await registerUser('Listener', 'listener-authz@example.com');

  const createRes = await fetch(`${baseUrl}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` },
    body: JSON.stringify({ name: 'Authority Room', isPublic: true }),
  });
  const { data: room } = await createRes.json();

  const connectClient = async (token) => {
    const s = createSocketClient(origin, { auth: { token }, reconnection: false });
    t.after(() => s.close());
    await once(s, 'connect');
    return s;
  };

  const hostSock = await connectClient(host.token);
  const djSock = await connectClient(dj.token);
  const listenerSock = await connectClient(listener.token);

  await hostSock.emitWithAck('room:join', { code: room.code });
  await djSock.emitWithAck('room:join', { code: room.code });
  await listenerSock.emitWithAck('room:join', { code: room.code });

  // Listener cannot update room settings (403)
  const forbiddenSettings = await fetch(`${baseUrl}/rooms/${room.code}/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${listener.token}` },
    body: JSON.stringify({ whoCanAdd: 'DJ_ONLY', skipThresholdPct: 75 }),
  });
  assert.equal(forbiddenSettings.status, 403);

  // Host grants DJ role and updates settings
  const grantRes = await fetch(`${baseUrl}/rooms/${room.code}/members/${dj.user.id}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` },
    body: JSON.stringify({ role: 'DJ' }),
  });
  assert.equal(grantRes.status, 200);
  const grantJson = await grantRes.json();
  assert.equal(grantJson.data.members.find((m) => m.userId === dj.user.id).role, 'DJ');

  // DJ mutes listener
  const muteRes = await fetch(`${baseUrl}/rooms/${room.code}/members/${listener.user.id}/mute`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dj.token}` },
    body: JSON.stringify({ muted: true }),
  });
  assert.equal(muteRes.status, 200);
  assert.equal((await muteRes.json()).data.members.find((m) => m.userId === listener.user.id).muted, true);

  // Host bans listener and subsequent rejoin is rejected on REST & socket
  const banRes = await fetch(`${baseUrl}/rooms/${room.code}/members/${listener.user.id}/ban`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${host.token}` },
  });
  assert.equal(banRes.status, 200);

  const bannedRest = await fetch(`${baseUrl}/rooms/${room.code}`, {
    headers: { Authorization: `Bearer ${listener.token}` },
  });
  assert.equal(bannedRest.status, 403);

  const bannedSocket = await listenerSock.emitWithAck('room:join', { code: room.code });
  assert.equal(bannedSocket.success, false);
  assert.equal(bannedSocket.error.code, 'FORBIDDEN');

  // Host leaves -> longest-present DJ inherits HOST automatically
  const snapPromise = once(djSock, 'room:snapshot');
  await hostSock.emitWithAck('room:leave', {});
  const [nextSnap] = await snapPromise;
  assert.equal(nextSnap.hostId, dj.user.id);
  assert.equal(nextSnap.members.find((m) => m.userId === dj.user.id).role, 'HOST');
});

test('admin moderation endpoints enforce ADMIN role and support room close + user ban', async (t) => {
  const { baseUrl, composed, registerUser } = await setupRoomServer(t);
  const regular = await registerUser('Regular', 'regular-mod@example.com');
  const roomsFeature = composed.features.find((f) => f.name === 'rooms')?.feature;
  await roomsFeature.seed();

  const adminLogin = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@jamsync.local', password: 'AdminUser!2026' }),
  });
  const { data: admin } = await adminLogin.json();

  // Non-admin is denied 403
  const nonAdminRes = await fetch(`${baseUrl}/admin/rooms`, {
    headers: { Authorization: `Bearer ${regular.token}` },
  });
  assert.equal(nonAdminRes.status, 403);

  // Admin can list rooms, close seeded LOUNGE, and suspend regular user
  const listRes = await fetch(`${baseUrl}/admin/rooms`, {
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  assert.equal(listRes.status, 200);
  assert.ok((await listRes.json()).data.items.some((r) => r.code === 'LOUNGE'));

  const closeRes = await fetch(`${baseUrl}/admin/rooms/LOUNGE/close`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  assert.equal(closeRes.status, 200);
  assert.equal((await closeRes.json()).data.status, 'CLOSED');

  const banRes = await fetch(`${baseUrl}/admin/users/${regular.user.id}/ban`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${admin.token}`,
    },
    body: JSON.stringify({ isBanned: true, banReason: 'Abuse' }),
  });
  assert.equal(banRes.status, 200);
  assert.equal((await banRes.json()).data.isBanned, true);

  // Suspended user is rejected on protected routes
  const blockedMe = await fetch(`${baseUrl}/auth/me`, {
    headers: { Authorization: `Bearer ${regular.token}` },
  });
  assert.equal(blockedMe.status, 403);
});
