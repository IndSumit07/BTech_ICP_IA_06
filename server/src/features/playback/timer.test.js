import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackTimer } from './timer.js';

function createFakeClock(start = 1_000) {
  let time = start;
  let nextId = 1;
  const pending = new Map();

  return {
    now: () => time,
    setTimer(fn, ms) {
      const id = nextId++;
      pending.set(id, { fn, at: time + ms });
      return id;
    },
    clearTimer(id) {
      pending.delete(id);
    },
    advance(ms) {
      time += ms;
      for (const [id, item] of [...pending.entries()]) {
        if (item.at <= time) {
          pending.delete(id);
          item.fn();
        }
      }
    },
    pendingCount: () => pending.size,
  };
}

test('timer schedules remaining duration, invalidates on pause/seek, and guards version', () => {
  const clock = createFakeClock(10_000);
  const timer = createPlaybackTimer({
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    now: clock.now,
  });

  const fired = [];
  const onExpire = (code, version) => fired.push({ code, version });

  const res = timer.schedule(
    'ROOM1',
    {
      trackId: 't1',
      isPlaying: true,
      positionMs: 5_000,
      durationMs: 30_000,
      updatedAtServer: 10_000,
      version: 1,
    },
    onExpire
  );
  assert.equal(res.remainingMs, 25_000);
  assert.equal(timer.has('ROOM1'), true);

  // Pause invalidates timer
  timer.schedule(
    'ROOM1',
    {
      trackId: 't1',
      isPlaying: false,
      positionMs: 12_000,
      durationMs: 30_000,
      updatedAtServer: 17_000,
      version: 2,
    },
    onExpire
  );
  assert.equal(timer.has('ROOM1'), false);
  assert.equal(clock.pendingCount(), 0);

  clock.advance(30_000);
  assert.deepEqual(fired, []);

  // Re-schedule with new version fires once with expectedVersion
  timer.schedule(
    'ROOM1',
    {
      trackId: 't1',
      isPlaying: true,
      positionMs: 20_000,
      durationMs: 30_000,
      updatedAtServer: 40_000,
      version: 3,
    },
    onExpire
  );
  clock.advance(10_000);
  assert.deepEqual(fired, [{ code: 'ROOM1', version: 3 }]);
  assert.equal(timer.size(), 0);
});

test('restoreAll schedules only active playing rooms on server restart', () => {
  const clock = createFakeClock(50_000);
  const timer = createPlaybackTimer({
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    now: clock.now,
  });

  const fired = [];
  const count = timer.restoreAll(
    [
      {
        code: 'A',
        playback: {
          trackId: 't1',
          isPlaying: true,
          positionMs: 10_000,
          durationMs: 20_000,
          updatedAtServer: 45_000,
          version: 4,
        },
      },
      {
        code: 'B',
        playback: {
          trackId: 't2',
          isPlaying: false,
          positionMs: 5_000,
          durationMs: 20_000,
          updatedAtServer: 45_000,
          version: 2,
        },
      },
    ],
    (code, version) => fired.push({ code, version })
  );

  assert.equal(count, 1);
  assert.equal(timer.has('A'), true);
  assert.equal(timer.has('B'), false);

  clock.advance(5_000);
  assert.deepEqual(fired, [{ code: 'A', version: 4 }]);
});
