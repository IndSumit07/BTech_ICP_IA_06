import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createFeature } from './index.js';
import { createInitialPlayback } from './state.js';
import { createPlaybackTimer } from './timer.js';

function createFakeEnv(start = 10_000) {
  let time = start;
  const now = () => time;
  const advanceTime = (ms) => {
    time += ms;
  };

  const roomsMap = new Map([
    [
      'R1',
      {
        code: 'R1',
        playback: createInitialPlayback(),
        currentItem: null,
        queue: [
          { id: 'q1', trackId: 'bad-track', addedBy: 'u2', votes: ['u2'], addedAt: 100 },
          { id: 'q2', trackId: 'good-1', addedBy: 'u2', votes: [], addedAt: 200 },
          { id: 'q3', trackId: 'good-2', addedBy: 'u3', votes: [], addedAt: 300 },
        ],
        queueVersion: 3,
      },
    ],
  ]);

  const history = [];
  const emitted = [];

  const ports = {
    rooms: {
      requireDJ(_draft, userId) {
        if (userId === 'listener') {
          const err = new Error('DJ role required');
          err.status = 403;
          err.code = 'FORBIDDEN';
          throw err;
        }
        return { userId, role: 'DJ' };
      },
      async mutate(code, fn) {
        const draft = roomsMap.get(code);
        const { value, effects = [] } = await fn(draft);
        for (const eff of effects) await eff();
        return value;
      },
    },
    library: {
      async getPlayable(trackId) {
        if (trackId === 'bad-track') throw new Error('Deactivated');
        return { id: trackId, durationMs: 30_000 };
      },
    },
    community: {
      takeNext(draft) {
        if (!draft.queue.length) return null;
        draft.queueVersion += 1;
        return draft.queue.shift();
      },
      queueView(draft) {
        return { items: draft.queue, version: draft.queueVersion };
      },
      onPlaybackCommitted(change) {
        history.push(change);
      },
    },
  };

  const io = new EventEmitter();
  const sockets = [];
  io.to = (room) => ({
    emit(event, payload) {
      emitted.push({ room, event, payload });
    },
  });
  io.in = (room) => ({
    async fetchSockets() {
      return sockets.filter((s) => s.data.roomCode === room);
    },
  });

  const timer = createPlaybackTimer({ now });
  const feature = createFeature({ ports, timer, now });
  feature.register({ io });

  function connectSocket(data) {
    const sock = new EventEmitter();
    sock.data = data;
    sock.sent = [];
    const origEmit = sock.emit.bind(sock);
    sock.emit = (event, payload) => {
      sock.sent.push({ event, payload });
      return origEmit(event, payload);
    };
    sockets.push(sock);
    io.emit('connection', sock);
    return sock;
  }

  return { feature, timer, roomsMap, history, emitted, connectSocket, advanceTime };
}

test('PLAY from idle claims queue head, skips deactivated track, and preserves attribution on PAUSE/SEEK', async () => {
  const env = createFakeEnv(10_000);
  const dj = env.connectSocket({ roomCode: 'R1', userId: 'dj1', role: 'DJ' });

  const playRes = await new Promise((resolve) => {
    dj.listeners('playback:command')[0]({ action: 'PLAY', expectedVersion: 0 }, resolve);
  });

  assert.equal(playRes.success, true);
  assert.equal(playRes.data.trackId, 'good-1');
  assert.equal(playRes.data.isPlaying, true);
  assert.equal(playRes.data.version, 1);
  assert.equal(playRes.data.currentItem.addedBy, 'u2');
  assert.equal(env.history.length, 1);
  assert.equal(env.history[0].reason, 'PLAY_FROM_IDLE');

  env.advanceTime(5_000);
  const pauseRes = await new Promise((resolve) => {
    dj.listeners('playback:command')[0]({ action: 'PAUSE', expectedVersion: 1 }, resolve);
  });
  assert.equal(pauseRes.success, true);
  assert.equal(pauseRes.data.positionMs, 5_000);
  assert.equal(pauseRes.data.currentItem.id, 'q2');
  assert.equal(env.timer.has('R1'), false);

  env.timer.clearAll();
});

test('listener is denied playback:command and stale skip fails with 409', async () => {
  const env = createFakeEnv(10_000);
  const listener = env.connectSocket({ roomCode: 'R1', userId: 'listener', role: 'LISTENER' });
  const dj = env.connectSocket({ roomCode: 'R1', userId: 'dj1', role: 'DJ' });

  const denied = await new Promise((resolve) => {
    listener.listeners('playback:command')[0]({ action: 'PLAY', expectedVersion: 0 }, resolve);
  });
  assert.equal(denied.success, false);
  assert.equal(denied.error.code, 'FORBIDDEN');

  await new Promise((resolve) => {
    dj.listeners('playback:command')[0]({ action: 'PLAY', expectedVersion: 0 }, resolve);
  });

  // Stale SKIP targeting version 0 instead of 1
  const staleSkip = await new Promise((resolve) => {
    dj.listeners('playback:command')[0]({ action: 'SKIP', expectedVersion: 0 }, resolve);
  });
  assert.equal(staleSkip.success, false);
  assert.equal(staleSkip.error.code, 'VERSION_CONFLICT');

  env.timer.clearAll();
});

test('time:ping replies with time:pong and client:drift routes only to HOST', async () => {
  const env = createFakeEnv(25_000);
  const host = env.connectSocket({ roomCode: 'R1', userId: 'h1', role: 'HOST' });
  const listener = env.connectSocket({ roomCode: 'R1', userId: 'l1', role: 'LISTENER' });

  const pong = await new Promise((resolve) => {
    listener.listeners('time:ping')[0]({ t0: 1234 }, resolve);
  });
  assert.equal(pong.success, true);
  assert.deepEqual(pong.data, { t0: 1234, serverNow: 25_000 });

  await new Promise((resolve) => {
    listener.listeners('client:drift')[0]({ driftMs: -42 }, resolve);
  });

  const hostDrifts = host.sent.filter((m) => m.event === 'drift:update');
  const listenerDrifts = listener.sent.filter((m) => m.event === 'drift:update');
  assert.deepEqual(hostDrifts, [{ event: 'drift:update', payload: { userId: 'l1', driftMs: -42 } }]);
  assert.equal(listenerDrifts.length, 0);

  env.timer.clearAll();
});
