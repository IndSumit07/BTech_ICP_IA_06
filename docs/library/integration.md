# Library & App Shell Integration Notes (Member 4)

## Server Integration (`server/src/features/library/index.js`)

Mount `createFeature({ db, ports })` in `server/src/app/compose.js` with a connected Mongoose `Connection` as `db`. Call `ready()` and `seed()` during startup/seeding, and register its router under `/api/v1` after bearer authentication populates `req.user`.

- **Exposed port (`ctx.ports.library`)**:
  - `getPlayable(trackId, code)`: Validates existence (404), `active === true` (403), non-empty stored `licence` (403), and private room visibility (`track.roomCode === code`, 403). Returns public track metadata `{ id, title, artist, coverUrl, durationMs, genre, moods, licence, attribution }`.
- **REST Endpoints**:
  - `GET /tracks` — Search (`search`), filter (`genre`, `mood`, `roomCode`), sort (`title`, `artist`, `duration`, `newest`), paginate (`page`, `limit`).
  - `GET /tracks/:id` — Single accessible track metadata.
  - `GET /tracks/:id/cover` — Cover SVG artwork.
  - `POST /tracks/:id/ticket` — Issues HMAC-SHA256 signed short-lived stream URL (`STREAM_URL_TTL_SEC`). Enforces room membership for room playback and restricts preview tickets to 10-second byte bounds.
  - `GET /tracks/:id/stream` — Verifies ticket or Bearer auth, returns `206 Partial Content` with `Accept-Ranges: bytes` / `Content-Range`, enforces 10-second preview boundary (`416` past preview cap), or redirects to signed remote Cloudinary/S3 URLs.
  - `POST /admin/tracks` — Admin-only global track upload (`403` for non-admin). Validates MIME, 25 MB max size, licence, and extracts WAV/audio duration.
  - `POST /rooms/:code/tracks` — Host-only private room upload (`403` for non-host).
  - `GET /admin/tracks`, `PATCH /admin/tracks/:id`, `GET /admin/stats` — Admin catalogue management and stats.

## Client Integration (`client/src/app/` & `client/src/features/library/`)

- **Composition**: `client/src/app/featureRegistry.js` uses `import.meta.glob('../features/*/index.js', { eager: true })` to mount `rooms` (`Auth`, `Home`, `Members`, `AdminModeration`), `playback` (`Player`), `community` (`Queue`, `Chat`, `ReactionOverlay`, `Profile`, `RoomHistory`), and `library` (`Library`, `TrackPicker`, `Admin`).
- **Routes**: `/`, `/room/:code`, `/library`, `/me`, `/admin`.
- **Shared Provider (`context.jsx`)**: Maintains `session`, `api(path, opts)`, single authenticated Socket.IO client, version-guarded snapshot folding (`room:snapshot`, `playback:state`, `queue:updated`, `room:members`), and `media.track(id)` / `media.url(id, { code, preview })`.
- **Mobile Player-First Layout**: `RoomPage.jsx` + `theme.css` render `Player` + `ReactionOverlay` at the top on mobile (`<= 899px`) with keyboard-accessible `Queue`, `Add tracks`, `Members`, `Chat`, and `History` tabs down to 360px.

## Postman & Socket Reference

- Member 4 Postman collection: [`docs/library/library.postman_collection.json`](library.postman_collection.json)
- Member 3 Postman collection: [`docs/community/community.postman_collection.json`](../community/community.postman_collection.json)
- Member 4 socket emission: `TrackPicker` emits `queue:add` (`{ trackId }`) with 5s acknowledgement handling.

## Automated Checks Verified

1. `node --test server/src/features/library/*.test.js` — **8/8 passed** (seed idempotency across 5 genres, search/filter/paging, `getPlayable` licence/active/private-room checks, expired & mismatched stream tickets, `206 Partial Content` Range seek & 10s preview `416` cap, WAV duration extraction, non-admin `403` upload denial, host private upload).
2. `cd client && npm test` — **7/7 passed** across 3 files (`App.test.jsx`, `Library.test.jsx`, `Admin.test.jsx`: snapshot version folding, route guards, socket `room:join`, keyboard tab navigation, Library search/filter/10s preview, TrackPicker `queue:add`, Admin global upload & `AdminModeration` tab).
3. `cd client && npx eslint src/app src/features/library` — **0 errors**.
4. `cd client && npm run build` — **Vite production build succeeded** (`dist/` generated).

## Prompts Used (Member 4)

- Milestone 1: Scaffolded `client/package.json`, Vite/Vitest/ESLint config, dark responsive `theme.css`, `AppProvider` with single authenticated socket and `media` resolver, `RoomPage` mobile-first tabs, and route composition.
- Milestone 2: Built `docs/library/catalogue.mjs`, `docs/library/tracks.md` (Batch 31–40), `server/src/features/library/tracks.js` with Mongoose `LibraryTrack` schema, `getPlayable`, `seed()`, and `Library.jsx` + `TrackPicker.jsx` with 10s preview.
- Milestone 3: Built `stream.js` (HMAC short-lived tickets + HTTP Range `206` + 10s preview enforcement), `uploads.js` (admin global & host private uploads, MIME/size/licence validation, WAV/audio duration extraction, Cloudinary/S3/local storage), and `Admin.jsx`.
- Milestone 4: Assembled `MUSIC.md`, `Readme.md`, `library.postman_collection.json`, and verified full 4-feature Vite production build.
