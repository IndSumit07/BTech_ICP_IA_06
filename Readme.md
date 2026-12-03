# PulseSync â€” Listen Together in Sync (PS06)

A full-stack MERN + Socket.IO synchronized listening room platform where listeners join rooms, vote on a shared queue, chat with live reactions, and stay in tight audio sync across laptop and mobile devices.

## Production deployment

Open [PulseSync on Vercel](https://pulse-sync-mu.vercel.app). Authentication, rooms, Socket.IO and signed media use [the Render API](https://pulse-sync-k4q9.onrender.com/api/v1/health).

| Service | Project root | Build | Start or output |
|---|---|---|---|
| Vercel | `client` | `npm run build` | `dist` |
| Render | `server` | `npm ci` | `npm start` |

Deploy both from `main`. On Render, set `CLIENT_URL=https://pulse-sync-mu.vercel.app` along with `MONGO_URI`, `JWT_SECRET` and `CLOUDINARY_URL`. Render supplies the port. The Vercel production domain defaults to the Render backend. If explicit Vercel overrides exist, use `VITE_API_BASE_URL=https://pulse-sync-k4q9.onrender.com/api/v1` and `VITE_SOCKET_URL=https://pulse-sync-k4q9.onrender.com` and rebuild the frontend.

## Run with MongoDB and Cloudinary

Set MONGO_URI, JWT_SECRET and CLOUDINARY_URL in server/.env. For new uploads the Cloudinary key needs permission to create authenticated audio assets (resource type video). Users, room settings, queues, playback state, track metadata, messages and listening history are stored in MongoDB. MongoDB stores each uploaded track’s Cloudinary public ID, file format and byte size. The API checks a stream ticket and proxies the requested bytes from Cloudinary.

From the repo root, install dependencies in client and server, run `npm run build --prefix client`, then `npm start --prefix server`. Open http://localhost:5000 and create an account. To initialize just the original sample music, run `npm run seed --prefix server -- --catalogue-only`. Seed audio is generated locally. Adding `--cloud-media` explicitly uploads those seed recordings to Cloudinary. Live socket connections and timing handles are process-local.

## Run the complete local demo

From the repository root with Node.js 22+ and npm installed:

```sh
npm ci --prefix server
npm ci --prefix client
npm run build --prefix client
npm run demo --prefix server
```

Open **http://localhost:5000**. This loopback-only demo launches a real MongoDB process, persists its database in `server/data/demo-db`, generates the catalogue and serves the React build, API, audio and sockets from Express. On first use the database helper downloads its MongoDB binary. If you already have a compatible mongod executable, set `MONGOMS_SYSTEM_BINARY` to its full path. Each demo restart starts a fresh signing session.

| Demo role | Email | Local demo password |
|---|---|---|
| Host | host@jamsync.local | HostUser!2026 |
| DJ | dj@jamsync.local | DjUser!2026 |
| Listener | listener@jamsync.local | Listener!2026 |
| Admin | admin@jamsync.local | AdminUser!2026 |

Join room **LOUNGE** or create a new room and open its invite link in a second browser. Add a track from the search panel and press Play as host. An invited listener can use a guest name. Open /admin with the admin account for catalogue management and moderation.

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

For a configured MongoDB database, run `npm run seed --prefix server` followed by `npm start --prefix server`. The demo command above uses its own local database. For access from phones, use the configured server, allow its LAN origin in CLIENT_URL, and build the client with both VITE variables empty for same-origin requests.

## Verification

Run `npm test --prefix server`, `npm test --prefix client` and `node --test client/src/features/playback/clock.test.js`. The browser scenario in [the verification script](server/scripts/verify-browser.cjs) uses local Chrome. Run it against the seeded demo with `npm run test:browser --prefix server`. Set CHROME_PATH to an alternate Chromium executable if needed. Set SYNC_PROOF=1 to include a late guest and sample all three browsers for 60 seconds.

The catalogue contains 40 seeded original recordings across five genres. See [MUSIC.md](MUSIC.md) for attribution. The browser tests run on one computer. The physical laptop-and-two-phone recording and narrated submission video require the team's devices.
The integrated desktop run passed 32 server tests, seven React tests and three clock/drift tests. A 60-sample Chrome run measured peak absolute displayed drift of 56 ms (host), 52 ms (listener) and 59 ms (late guest) on one computer.
