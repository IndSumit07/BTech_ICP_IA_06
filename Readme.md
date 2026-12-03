# PulseSync — Listen Together in Sync (PS06)

A full-stack MERN + Socket.IO synchronized listening room platform where listeners join rooms, vote on a shared queue, chat with live reactions, and stay in tight audio sync across laptop and mobile devices.

## Architecture & Team Ownership

- **Stack**: React 18 + Vite (ESM), Node.js (ESM) + Express + Socket.IO, MongoDB + Mongoose, Cloudinary/S3 or local verified media storage.
- **Member 1 (`rooms`)**: Auth (`/auth/*`), Room lifecycle (`/rooms/*`), roles (`HOST`, `DJ`, `LISTENER`), moderation, and server composition (`server/package.json`, `server/src/app/*`).
- **Member 2 (`playback`)**: Authoritative playback state reducer, track-end timers, clock offset sync (`time:ping`/`pong`), and drift-correcting React `Player`.
- **Member 3 (`community`)**: Shared ordered queue (`queue:add`, `queue:vote`, `queue:remove`, `queue:reorder`), skip threshold ballots, chat, floating reactions, room history, and listening stats.
- **Member 4 (`library` & shell)**: Vite/React app shell, routing (`/`, `/room/:code`, `/library`, `/me`, `/admin`), responsive dark theme, searchable licensed track catalogue, `Range` + short-lived ticket streaming, 10-second previews, admin/host uploads, `MUSIC.md`, and `Readme.md`.

## Setup (Fresh Clone)

### 1. Environment Variables

Copy the templates into `.env` files on each side:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

- **`server/.env`**:
  - `PORT=5000`
  - `CLIENT_URL=http://localhost:5173`
  - `MONGO_URI=` (local MongoDB or Atlas URI)
  - `JWT_SECRET=` (high-entropy signing secret)
  - `CLOUDINARY_URL=` (optional for remote uploads; local verified storage is used in dev/test when unset)
  - `STREAM_URL_TTL_SEC=3600`
- **`client/.env`**:
  - `VITE_API_BASE_URL=http://localhost:5000/api/v1`
  - `VITE_SOCKET_URL=http://localhost:5000`

### 2. Client Scripts (`client/`)

```bash
cd client
npm install
npm run dev      # Start Vite dev server on :5173
npm test         # Run Vitest unit & component suite
npm run lint     # Run ESLint
npm run build    # Production bundle in client/dist/
```

### 3. Server Feature Tests

```bash
node --test server/src/features/library/*.test.js
node --test server/src/features/community/*.test.js
node --test server/src/features/playback/*.test.js
node --test server/src/features/rooms/*.test.js
```

*(Note: `server/package.json` and `server/src/app/main.js` are owned by Member 1; run `npm install`, `npm run seed`, and `npm run dev` in `server/` once M1 lands the server entry point.)*

## Implemented Feature Status

| Area | Status | Notes |
|---|---|---|
| Client Shell & Routing (`/`, `/room/:code`, `/library`, `/me`, `/admin`) | Implemented & tested | Responsive down to 360px, player-first mobile tabs, single authenticated socket |
| Licensed Track Catalogue & 10s Preview | Implemented & tested | Search, genre/mood filter, sort, pagination, `TrackPicker` -> `queue:add` |
| Authorized Range Streaming & Short-lived Tickets | Implemented & tested | `206 Partial Content` seeking, 10s preview byte cap, expired/private rejection |
| Admin Global & Host Private Uploads | Implemented & tested | MIME/size/licence validation, WAV/audio duration extraction, Cloudinary/S3/local |
| Seed Catalogue (`MUSIC.md`) | Partial (20/40 seeded) | Batches 21–30 (M3) & 31–40 (M4) verified & seeded; Batch 11–20 metadata ready; Batch 01–10 pending M1 |
| Rooms, Playback & Community Features | Landed by M1/M2/M3 | Feature modules present under `server/src/features/*` and `client/src/features/*` |

## Known Limitations

- `server/package.json` and `server/src/app/{main,compose}.js` are pending M1 integration commit on `main`.
- Batch 01–10 (`docs/rooms/tracks.md`) and Batch 11–20 audio binaries are pending teammate handoff before all 40 seed tracks have local/remote audio files.
- Physical three-device (laptop + 2 phones) live timing run requires the full Express + MongoDB server entrypoint to be running.
