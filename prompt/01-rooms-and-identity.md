# Member 1 · Rooms, identity and server integration

Use this file as the starting prompt for member 1's AI session. Work on main using the milestone publishing steps in the team contract.

You own AUTH-1, ROOM-1, ROLE-1 and DISC-1. Give the team a working path from sign-in to a room shared by two people. Your server integration code joins the other modules through their public interfaces.

## MERN implementation

Build your assigned part of the complete MERN application using MongoDB with Mongoose, Express on Node.js, React with Vite, and Socket.IO for live events. Use Express middleware for JWT authentication, Mongoose models for users and rooms, and React forms for sign-in and room management. Supporting npm packages are allowed. Coordinate manifest and lockfile changes with M1 (server) or M4 (client). Use the shared environment keys in TEAM-CONTRACT.md.

## Before editing

Read [the shared contract](TEAM-CONTRACT.md) from the repository, inspect the actual Git tree and existing code, and check applicable repo instructions. The tree below is a target layout. At planning time the repository contained an empty Readme.md and empty client and server directories. Verify the current state before scaffolding. Use the PS06 brief supplied by your team for requirement details. If this prompt was copied into another tool, attach TEAM-CONTRACT.md with it. If a dependency or interface is missing, identify the exact gap to its owner and use a contract-shaped fixture in your tests while they land it. Keep unverified results, assets and credentials out of completion claims.

## File and folder ownership

```text
fullstack-exam/
  prompt/                            four member prompts + TEAM-CONTRACT.md (read together)
  SPEC.md, PROMPTS.md, .gitignore     M1 | integration spec, compiled actual prompt log, ignores
  Readme.md, MUSIC.md                M4 | setup/submission guide and verified track credits
  client/
    package*.json, .env.example, .env      M4 | includes package-lock.json
    index.html, vite.config.js       M4 | client build, lint/format config also M4
    src/app/                         M4 | main.jsx, App.jsx, RoomPage.jsx, theme.css
    src/features/rooms/              M1 | index.js, Home.jsx, Members.jsx, Auth.jsx
    src/features/playback/           M2 | index.js, Player.jsx, clock.js, drift.js
    src/features/community/          M3 | index.js, Queue.jsx, Chat.jsx, Profile.jsx
    src/features/library/            M4 | index.js, Library.jsx, TrackPicker.jsx, Admin.jsx
  server/
    package*.json, .env.example, .env      M1 | includes package-lock.json, server lint/format config
    src/app/                         M1 | main.js, compose.js, roomStore.js, security.js
    src/features/rooms/              M1 | index.js, auth.js, membership.js, models.js
    src/features/playback/           M2 | index.js, state.js, timer.js, handlers.js
    src/features/community/          M3 | index.js, queue.js, social.js, history.js
    src/features/library/            M4 | index.js, tracks.js, stream.js, uploads.js
    scripts/seed.js                  M1 | calls each feature's seed function when needed
  docs/{rooms,playback,community,library}/   M1/M2/M3/M4 respectively | evidence & prompt notes
```

Edit only M1 paths. Put additional private helpers, styles and tests inside your own feature directories. For shared paths the named owner applies changes. Place your test evidence, handoff notes and actual prompt excerpts in `docs/rooms/`. Keep the four assignment files read-only during implementation.

## Four deliverables

### 1. Foundation and sign-in

Publish the Node ESM/Express/Mongoose/Socket.IO server baseline first. Provide server dev, seed, test and lint scripts, documented environment variables, CORS, Helmet, central errors and rate limiting. Implement register/login/logout and protected REST and socket sessions with bcrypt and JWT. Ignore credentials, validate inputs and keep errors consistent. Supply the auth UI and Home component for the shell.

### 2. Room lifecycle

Implement create (name, cover, public/private), invite link and code, join/leave, presence, recent rooms and public rooms with active listener count and current track. Assemble REST and socket snapshots via the contract. Add idempotent role-based seed accounts and a room. Test rejoin, multiple tabs and private-room exclusion from search.

### 3. Authority and recovery

Enforce room roles on the server, DJ grant/revoke, settings, mute, kick/ban, host transfer and admin moderation of rooms/users. Expose these controls in Members and provide admin moderation UI for M4 to mount. Reject banned rejoins. On host departure choose longest-present DJ then longest-present member. Close an empty room after 10 minutes, cancel on rejoin. Cover token expiry, logout, disconnect and duplicate sockets. Named guest invite join is P1, after authenticated access works.

### 4. Integration and evidence

Wire module registration, feature-owned Room schema fragments, serialized writes, read-consistent snapshots and seed calls. Compile SPEC.md and the running root PROMPTS.md from dated entries supplied by all four members (10–20 key prompts actually used, each with result). Supply rooms/auth Postman requests and socket rows under docs/rooms. Demo a host leaving, a DJ inheriting authority and a banned user being rejected. Include a fresh-clone server setup check.

## Acceptance and handoff

As part of the team seed library, verify ten playable tracks in your assigned batch (01–10). Each member records source, artist, cover rights, licence, attribution and verified audio reference in `docs/rooms/tracks.md`. Coordinate genre coverage and duplicates before sourcing. M4 imports the four batches into the seed and MUSIC.md.

Work through one milestone at a time. For each, deliver a working increment and an acceptance check, then have the contributor review the diff and commit it under their own account. Across the four milestones include automated success, denial/failure and recovery or concurrency cases, plus an integrated check with real services. Validate applicable forms and API/socket inputs, loading/empty/error/success states, keyboard use and mobile layout. Review one teammate's milestone diff and give one viva-ready demo. Log the exact checks run, observed outcomes and anything needing a teammate or physical device. Compare planned and actual effort at the midpoint so the team can rebalance before the final merge.
