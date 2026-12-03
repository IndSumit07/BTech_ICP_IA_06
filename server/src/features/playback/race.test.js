import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackService } from './handlers.js';
import { createInitialPlayback } from './state.js';
import { createPlaybackTimer } from './timer.js';

function createSerializedEnv() {
  const room = {
    code: 'RACE',
    playback: {
      ...createInitialPlayback(),
      trackId: 't1',
      isPlaying: true,
      positionMs: 29_000,
      durationMs: 30_000,
      updatedAtServer: 1_000,
      version: 1,
    },
    currentItem: { id: 'q1', trackId: 't1', addedBy: 'u1', votes: [], addedAt: 100 },
    queue: [
      { id: 'q2', trackId: 't2', addedBy: 'u2', votes: [], addedAt: 200 },
      { id: 'q3', trackId: 't3', addedBy: 'u3', votes: [], addedAt: 300 },
    ],
    queueVersion: 2,
  };

  let lock = Promise.resolve();
  const commits = [];

  const ports = {
    rooms: {
      requireDJ: () => ({ role: 'DJ' }),
      mutate(_code, fn) {
        const next = lock.then(async () => {
          const { value, effects = [] } = await fn(room);
          for (const eff of effects) await eff();
          return value;
        });
        lock = next.catch(() => {});
        return next;
      },
    },
    library: {
      getPlayable: async (id) => ({ id, durationMs: 45_000 }),
    },
    community: {
      takeNext: (draft) => {
        if (!draft.queue.length) return null;
        draft.queueVersion += 1;
        return draft.queue.shift();
      },
      queueView: (draft) => ({ items: draft.queue, version: draft.queueVersion }),
      onPlaybackCommitted: (change) => commits.push(change),
    },
  };

  const timer = createPlaybackTimer();
  const service = createPlaybackService({ ports, timer, now: () => 2_000 });
  return { room, service, timer, commits };
}

test('simultaneous DJ SKIP commands advance only once', async () => {
  const { room, service, timer, commits } = createSerializedEnv();

  const [r1, r2] = await Promise.allSettled([
    service.handleCommand({ code: 'RACE', userId: 'dj1', payload: { action: 'SKIP', expectedVersion: 1 } }),
    service.handleCommand({ code: 'RACE', userId: 'dj2', payload: { action: 'SKIP', expectedVersion: 1 } }),
  ]);

  assert.equal(r1.status, 'fulfilled');
  assert.equal(r2.status, 'rejected');
  assert.equal(r2.reason.code, 'VERSION_CONFLICT');
  assert.equal(room.playback.trackId, 't2');
  assert.equal(room.playback.version, 2);
  assert.equal(commits.length, 1);
  timer.clearAll();
});

test('timer expiration versus manual SKIP race advances only once', async () => {
  const { room, service, timer, commits } = createSerializedEnv();

  const [skipRes] = await Promise.all([
    service.handleCommand({ code: 'RACE', userId: 'dj1', payload: { action: 'SKIP', expectedVersion: 1 } }),
    service.handleTimerExpire('RACE', 1),
  ]);

  assert.equal(skipRes.trackId, 't2');
  assert.equal(room.playback.trackId, 't2');
  assert.equal(room.playback.version, 2);
  assert.equal(commits.length, 1);
  timer.clearAll();
});
