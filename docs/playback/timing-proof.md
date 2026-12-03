# Timing Proof & Viva Notes (`M2`)

## Ahead / Behind Drift Correction

Every second, the client compares `audio.currentTime * 1000` against `expectedPositionMs(playback, clock.getServerNow())`:
- **Signed drift**: `driftMs = actualMs - expectedMs`.
- **Ahead (`driftMs > 0`)**:
  - `60 < driftMs <= 500`: temporarily set `audio.playbackRate = 0.97` so the server clock catches up smoothly without an audible jump.
  - `driftMs > 500`: hard seek `audio.currentTime = expectedMs / 1000` and reset `playbackRate = 1`.
- **Behind (`driftMs < 0`)**:
  - `60 < |driftMs| <= 500`: temporarily set `audio.playbackRate = 1.03` so the client catches up smoothly.
  - `|driftMs| > 500`: hard seek `audio.currentTime = expectedMs / 1000` and reset `playbackRate = 1`.
- **In sync (`|driftMs| <= 60`)**: restore `audio.playbackRate = 1`.

## Automated Verification Results

- `node --test server/src/features/playback/*.test.js` — **10/10 tests passed** (reducer, timer, handlers, and simultaneous DJ/timer race tests).
- `node --test client/src/features/playback/clock.test.js` — **3/3 tests passed** (6-sample median-of-3-lowest-RTT clock sync, 30s/visibility/reconnect refresh, boundaries, 3-5 min skew, paused/buffering/stale states).

## Physical 3-Device Check (Pending Live Composition & Hardware Run)

- **Target setup**: 1 laptop (Host) + 2 phones (Listeners, one joining mid-song) for 60 seconds, visible drift `< 150 ms`.
- **Script**: `docs/playback/device-sync-check.mjs`
- **Status**: Pending M1/M4 server & client app composition and physical device run.
