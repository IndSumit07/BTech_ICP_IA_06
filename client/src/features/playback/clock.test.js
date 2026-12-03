import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOffsetSample, selectMedianOffset, createClockSync } from './clock.js';
import {
  expectedPositionMs,
  computeDriftMs,
  decideCorrection,
  getDriftSeverity,
  isFreshPlaybackState,
} from './drift.js';

test('selectMedianOffset picks median of 3 lowest RTT samples even with large clock skew', () => {
  // Client clock is 5 minutes (300,000 ms) behind server clock
  const raw = [
    { rtt: 120, offset: 300_500 },
    { rtt: 20, offset: 300_010 },
    { rtt: 15, offset: 300_005 },
    { rtt: 90, offset: 299_800 },
    { rtt: 25, offset: 300_020 },
    { rtt: 200, offset: 301_000 },
  ];
  // 3 lowest RTTs: 15 (300_005), 20 (300_010), 25 (300_020) -> median is 300_010
  assert.equal(selectMedianOffset(raw), 300_010);

  const sample = computeOffsetSample({ t0: 1000, serverNow: 301_020, t3: 1040 });
  assert.equal(sample.rtt, 40);
  assert.equal(sample.offset, 300_000);
});

test('createClockSync collects 6 samples, refreshes every 30s, on visibility return, and on reconnect', async () => {
  let clientTime = 10_000;
  const serverSkew = 180_000; // 3 minutes ahead
  let intervalCb = null;
  let pingCalls = 0;

  const socket = {
    on() {},
    off() {},
    emit(event, payload, ack) {
      if (event === 'time:ping') {
        pingCalls += 1;
        const rtt = pingCalls % 2 === 0 ? 20 : 40;
        clientTime += rtt;
        ack({
          success: true,
          data: { t0: payload.t0, serverNow: payload.t0 + rtt / 2 + serverSkew },
        });
      }
    },
  };

  const clock = createClockSync({
    socket,
    now: () => clientTime,
    setIntervalFn: (fn) => {
      intervalCb = fn;
      return 1;
    },
    clearIntervalFn: () => {
      intervalCb = null;
    },
    refreshIntervalMs: 30_000,
  });

  await clock.syncNow();
  assert.equal(pingCalls, 6);
  assert.equal(clock.getOffsetMs(), serverSkew);
  assert.equal(clock.getServerNow(), clientTime + serverSkew);

  await clock.start();
  assert.equal(pingCalls, 12);
  await intervalCb();
  assert.equal(pingCalls, 18);

  await clock.handleVisibilityChange('hidden');
  assert.equal(pingCalls, 18);
  await clock.handleVisibilityChange('visible');
  assert.equal(pingCalls, 24);

  await clock.handleReconnect();
  assert.equal(pingCalls, 30);

  clock.stop();
  assert.equal(intervalCb, null);
});

test('decideCorrection handles boundaries, ahead/behind rates, paused, buffering, and stale states', () => {
  // Boundaries: <= 60 restores 1x
  assert.deepEqual(decideCorrection(60), { mode: 'RESTORE', rate: 1, seek: false });
  assert.deepEqual(decideCorrection(-60), { mode: 'RESTORE', rate: 1, seek: false });

  // 61..500: 0.97x ahead, 1.03x behind
  assert.deepEqual(decideCorrection(61), { mode: 'RATE', rate: 0.97, seek: false });
  assert.deepEqual(decideCorrection(-61), { mode: 'RATE', rate: 1.03, seek: false });
  assert.deepEqual(decideCorrection(500), { mode: 'RATE', rate: 0.97, seek: false });
  assert.deepEqual(decideCorrection(-500), { mode: 'RATE', rate: 1.03, seek: false });

  // > 500: hard seek
  assert.deepEqual(decideCorrection(501), { mode: 'SEEK', rate: 1, seek: true });
  assert.deepEqual(decideCorrection(-501), { mode: 'SEEK', rate: 1, seek: true });

  // Paused and buffering do not adjust
  assert.deepEqual(decideCorrection(900, { isPlaying: false }), { mode: 'NONE', rate: 1, seek: false });
  assert.deepEqual(decideCorrection(900, { isBuffering: true }), { mode: 'NONE', rate: 1, seek: false });

  // Paused expectedPositionMs does not advance with serverNow
  const pausedPb = { trackId: 't1', isPlaying: false, positionMs: 12_000, updatedAtServer: 1_000, version: 2 };
  assert.equal(expectedPositionMs(pausedPb, 99_000), 12_000);
  assert.equal(computeDriftMs(12.05, pausedPb, 99_000), 50);

  // Stale state check
  assert.equal(isFreshPlaybackState({ version: 1 }, 2), false);
  assert.equal(isFreshPlaybackState({ version: 2 }, 2), true);

  // Severity colors
  assert.equal(getDriftSeverity(-99), 'green');
  assert.equal(getDriftSeverity(100), 'amber');
  assert.equal(getDriftSeverity(-300), 'red');
});
