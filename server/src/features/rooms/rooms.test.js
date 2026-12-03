import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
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

  const composed = await composeApp({
    config,
    mongooseInstance: isolatedMongoose,
    securityOptions: { apiLimit: 500, authLimit: 500 },
  });

  const server = composed.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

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

  return { baseUrl, composed, registerUser };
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
