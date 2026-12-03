# Member 1 · Milestone 1 Evidence (Foundation & Sign-In)

## Scope Delivered
- **Server baseline (`server/package.json`, `server/eslint.config.js`, `server/src/app/*`)**:
  - Node ESM Express + Mongoose + Socket.IO server (`main.js`, `compose.js`, `roomStore.js`, `security.js`).
  - Scripts: `npm run dev`, `npm start`, `npm run seed`, `npm test`, `npm run lint`.
  - Startup env validation (`MONGO_URI`, `JWT_SECRET` required; `CLOUDINARY_URL` checked lazily via `requireUploadConfig`).
  - Helmet, CORS (allow-list from `CLIENT_URL`), general API rate limiter, auth rate limiter, Zod body validation, and normalized `{ success, error: { code, message, details? } }` responses without stack traces.
  - Serialized per-room mutation lock (`roomStore.mutate` / `roomStore.read`) with nested draft sharing and post-commit `effects`.
- **Auth REST & Socket Sessions (`server/src/features/rooms/*`, `server/scripts/seed.js`)**:
  - `POST /api/v1/auth/register` (bcrypt hashing, forces `role: 'USER'`, 409 on duplicate email).
  - `POST /api/v1/auth/login` (bcrypt verification, 403 on banned user, 401 on invalid credentials).
  - `POST /api/v1/auth/logout` (protected; records `jti` revocation and disconnects active sockets using that `jti`).
  - `GET /api/v1/auth/me` (protected; returns current user).
  - Socket.IO handshake `auth.token` guard (`auth:ready`, `auth:whoami`, disconnect presence cleanup).
  - Idempotent `scripts/seed.js` calling each composed feature's `seed()`.
- **Client Rooms Feature Shell (`client/src/features/rooms/*`)**:
  - Named exports `Auth`, `Home`, `Members`, `AdminModeration` in `client/src/features/rooms/index.js`.
  - Accessible, mobile-ready (`>=360px`) `Auth` and `Home` forms with client validation, loading, error, and empty states.

## Key Prompt Used
- **2026-12-03**: Implemented Milestone 1 server foundation, JWT/bcrypt auth REST + Socket.IO session guards, `roomStore` serialized lock, seed runner, and client `Auth`/`Home` components per `TEAM-CONTRACT.md`.

## Notes for Teammates
- M2/M3/M4: `compose.js` automatically discovers `server/src/features/<name>/index.js` (`createFeature(ctx)` + `roomFields`) once committed, passes `ctx.db` (`mongoose.connection`), populates both `req.user.id` and `req.user.userId` (plus `socket.data.userId`), and uses uppercase room `code` as the Socket.IO room channel.
- M4: `client/src/features/rooms/index.js` exports `Auth`, `Home`, `Members`, and `AdminModeration` with the `{ session, api, socket, room, media, navigate, onSessionChange }` contract.
- Automated verification after rebasing onto `origin/main`: `npm run lint` passed with 0 errors, and `npm test` passed all 17/17 tests across `rooms`, `app`, `playback`, and `community` (including `community.integration.test.cjs` backed by `mongodb-memory-server`).
