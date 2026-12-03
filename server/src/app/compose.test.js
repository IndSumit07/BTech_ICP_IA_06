import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { composeApp, mergeRoomFields } from './compose.js';
import { loadConfig } from './security.js';

test('mergeRoomFields combines disjoint feature fragments and rejects collisions', () => {
  const merged = mergeRoomFields([
    { name: 'rooms', mod: { roomFields: { code: String, name: String } } },
    { name: 'playback', mod: { roomFields: { playback: Object } } },
  ]);
  assert.deepEqual(Object.keys(merged), ['code', 'name', 'playback']);

  assert.throws(
    () =>
      mergeRoomFields([
        { name: 'rooms', mod: { roomFields: { code: String } } },
        { name: 'other', mod: { roomFields: { code: String } } },
      ]),
    /Duplicate Room schema field "code"/
  );
});

test('composeApp wires features, ports, health endpoint, and central error handler', async () => {
  const isolatedMongoose = new mongoose.Mongoose();
  const config = loadConfig({
    PORT: '0',
    CLIENT_URL: 'http://localhost:5173',
    MONGO_URI: 'mongodb://127.0.0.1:27017/jamsync_compose_test',
    JWT_SECRET: 'compose-test-secret-key-at-least-32-chars',
  });

  const composed = await composeApp({
    config,
    mongooseInstance: isolatedMongoose,
  });

  assert.ok(composed.models.Room);
  assert.ok(composed.models.User);
  assert.ok(composed.models.RevokedToken);
  assert.ok(composed.ports.rooms);
  assert.equal(typeof composed.ports.rooms.mutate, 'function');
  assert.equal(typeof composed.ports.rooms.read, 'function');
  assert.equal(typeof composed.ports.rooms.requireMember, 'function');
  assert.equal(typeof composed.ports.rooms.requireDJ, 'function');
  assert.equal(typeof composed.ports.rooms.activeIds, 'function');

  const server = composed.app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  try {
    const { port } = server.address();
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.data.status, 'ok');
    assert.ok(healthJson.data.features.includes('rooms'));

    const missingRes = await fetch(`http://127.0.0.1:${port}/api/v1/does-not-exist`);
    assert.equal(missingRes.status, 404);
    const missingJson = await missingRes.json();
    assert.equal(missingJson.success, false);
    assert.equal(missingJson.error.code, 'NOT_FOUND');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
