# PS06 Integration Specification (`SPEC.md`)

## Architecture
- **Modular Monolith**: React + Vite client (`client/`) communicating with a single Node.js ESM Express + Socket.IO + Mongoose server (`server/`).
- **Composition Root**: `server/src/app/compose.js` merges disjoint `roomFields` from `rooms`, `library`, `community`, and `playback` into one compiled `Room` Mongoose model, registers REST routes under `/api/v1`, wires JWT Socket.IO authentication, and exposes `ctx.ports` + serialized `roomStore.mutate(code, fn)`.

## Feature Port Contracts
| Provider | Port | Responsibility |
|---|---|---|
| `rooms` (M1) | `mutate(code, fn)`, `read(code)`, `activeIds(code)`, `requireMember`, `requireDJ`, `requireHost`, `requireAuth` | Serialized per-room locking, post-commit effects, presence tracking, and role guards |
| `playback` (M2) | `advance(draft, { reason, expectedVersion }, effects)`, `view(draft)`, `restoreTimers(rooms)` | Authoritative playback state transitions and track-end timers |
| `community` (M3) | `takeNext(draft)`, `queueView(draft)`, `reconcileSkip(draft, effects)`, `onPlaybackCommitted`, `onPresenceCommitted` | Queue ordering, skip voting, chat, history, and listening stats |
| `library` (M4) | `getPlayable(trackId, code)` | Licensed track metadata and room visibility checks |

## Response & Error Envelopes
- Success: `{ success: true, data, message? }`
- Error: `{ success: false, error: { code, message, details? } }` (stack traces suppressed)
