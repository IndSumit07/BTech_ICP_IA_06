# Milestone 1 — Server Playback State (`M2`)

## Implemented Files (M2-owned)

- `server/src/features/playback/state.js` — `roomFields`, `createInitialPlayback`, `reducePlayback`, `computePositionMs`, `viewPlayback`, `assertExpectedVersion`
- `server/src/features/playback/timer.js` — `createPlaybackTimer` (`schedule`, `clear`, `restoreAll`, `clearAll`)
- `server/src/features/playback/handlers.js` — `createPlaybackService` (`advance`, `handleCommand`, `handleTimerExpire`, `restoreTimers`, `registerSocketHandlers` for `time:ping`, `playback:command`, `client:drift`)
- `server/src/features/playback/index.js` — `createFeature(ctx)` and `roomFields` export

## Verification

Command run:
```bash
node --test server/src/features/playback/*.test.js
```

Result:
- 8 tests passed, 0 failed (`state.test.js`, `timer.test.js`, `handlers.test.js`).
- Covered: `PLAY` from idle claiming queue head, skipping deactivated tracks via `library.getPlayable`, `PAUSE` elapsed time accounting, `SEEK` clamping to `durationMs`, role enforcement (`FORBIDDEN` for listener), `VERSION_CONFLICT` (409) on stale `expectedVersion`, timer invalidation on pause/seek and `restoreAll` on restart, `time:ping`/`time:pong`, and host-only `client:drift` routing.

## Dependencies / Integration Notes

- Uses `ctx.ports.rooms` (`mutate`, `requireDJ`), `ctx.ports.community` (`takeNext`, `queueView`, `onPlaybackCommitted`), and `ctx.ports.library` (`getPlayable`).
- `roomFields` uses plain object/primitive definitions so it works both standalone in unit tests and when merged into the Mongoose `Room` schema by M1 in `compose.js`.
