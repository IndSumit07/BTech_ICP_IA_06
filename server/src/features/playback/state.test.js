import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialPlayback,
  reducePlayback,
  computePositionMs,
  viewPlayback,
} from './state.js';

test('reducePlayback handles PLAY, PAUSE with elapsed time, and clamped SEEK', () => {
  const initial = {
    ...createInitialPlayback(),
    trackId: 't1',
    durationMs: 120_000,
    isPlaying: false,
    positionMs: 10_000,
    updatedAtServer: 1_000,
    version: 1,
  };

  // PLAY from paused
  const played = reducePlayback(initial, { action: 'PLAY', expectedVersion: 1 }, 5_000);
  assert.equal(played.changed, true);
  assert.equal(played.playback.isPlaying, true);
  assert.equal(played.playback.positionMs, 10_000);
  assert.equal(played.playback.updatedAtServer, 5_000);
  assert.equal(played.playback.version, 2);

  // PAUSE after 15s elapsed
  const paused = reducePlayback(played.playback, { action: 'PAUSE', expectedVersion: 2 }, 20_000);
  assert.equal(paused.changed, true);
  assert.equal(paused.playback.isPlaying, false);
  assert.equal(paused.playback.positionMs, 25_000);
  assert.equal(paused.playback.version, 3);

  // SEEK beyond duration clamps to durationMs
  const seeked = reducePlayback(
    paused.playback,
    { action: 'SEEK', positionMs: 999_999, expectedVersion: 3 },
    21_000
  );
  assert.equal(seeked.changed, true);
  assert.equal(seeked.playback.positionMs, 120_000);
  assert.equal(seeked.playback.version, 4);
});

test('reducePlayback rejects stale expectedVersion and invalid inputs', () => {
  const active = {
    ...createInitialPlayback(),
    trackId: 't1',
    durationMs: 60_000,
    version: 3,
  };

  assert.throws(
    () => reducePlayback(active, { action: 'PLAY', expectedVersion: 2 }, 1_000),
    { status: 409, code: 'VERSION_CONFLICT' }
  );

  assert.throws(
    () => reducePlayback(active, { action: 'SEEK', positionMs: -5, expectedVersion: 3 }, 1_000),
    { status: 400, code: 'INVALID_POSITION' }
  );

  assert.throws(
    () => reducePlayback(createInitialPlayback(), { action: 'SEEK', positionMs: 100 }, 1_000),
    { status: 409, code: 'NO_ACTIVE_TRACK' }
  );
});

test('computePositionMs and viewPlayback reflect elapsed time and attribution', () => {
  const draft = {
    playback: {
      trackId: 't2',
      isPlaying: true,
      positionMs: 5_000,
      durationMs: 30_000,
      updatedAtServer: 10_000,
      version: 2,
    },
    currentItem: { id: 'q1', trackId: 't2', addedBy: 'u1', votes: ['u1'], addedAt: 9_000 },
  };

  assert.equal(computePositionMs(draft.playback, 18_000), 13_000);
  assert.equal(computePositionMs(draft.playback, 50_000), 30_000);

  const view = viewPlayback(draft);
  assert.equal(view.trackId, 't2');
  assert.equal(view.currentItem.addedBy, 'u1');
  assert.equal('durationMs' in view, false);
});
