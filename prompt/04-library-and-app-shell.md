# Member 4 · Licensed music, streaming and the app shell

Use this file as the starting prompt for member 4's AI session. Work on main using the milestone publishing steps in the team contract.

You own LIB-1, LIB-2, the client entry points and the assembled user experience. Deliver music all three test devices can actually seek and play.

## MERN implementation

Build your assigned part of the complete MERN application using MongoDB with Mongoose, Express on Node.js, React with Vite, and Socket.IO for live events. Build the Vite/React shell, query Express for catalogue and playback access, and store verified track metadata in MongoDB through Mongoose. Use Cloudinary for uploads. Read its credentials only on the server. Supporting npm packages are allowed. Coordinate manifest and lockfile changes with M1 (server) or M4 (client). Use the shared environment keys in TEAM-CONTRACT.md.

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

Edit only M4 paths. Put additional private helpers, styles and tests inside your own feature directories. For shared paths the named owner applies changes. Place your test evidence, handoff notes and actual prompt excerpts in `docs/library/`. Keep the four assignment files read-only during implementation.

## Four deliverables

### 1. Client foundation and pages

Publish the React/Vite ESM baseline and client manifest/lockfile first. Provide dev/build/test/lint scripts, documented environment variables, one authenticated client socket, routing and the shared room provider. Mount /, /room/:code, /library, /me and /admin from the agreed exports. Implement mobile player-first layout with Queue/Members/Chat tabs, keyboard controls, dark accessible colours and visible data states down to 360 px. Use an original product name and artwork.

### 2. Searchable licensed catalogue

Implement Track model, search by title, artist, genre and mood, filters, paging, a 10-second preview and room TrackPicker that submits queue:add. Seed at least 40 playable, individually verified tracks across five genres with covers and track-level source, licence and attribution in MUSIC.md. Use verified licensed assets or original recordings with documented permission. Store durationMs and test real playback. If evidence or assets are missing, flag the exact missing entries and continue other work. Never invent permission, a source URL, an artist or a licence.

### 3. Authorized media and admin

Deliver member-authorized Range playback or short-lived signed URLs that work with an HTML audio element, seeking and mobile playback. Implement authenticated catalogue previews separately from room playback authorization. Require stored licence for every playable track. Implement admin global uploads, host private-room uploads with room-only access, MIME/size/licence validation, metadata and duration extraction, configurable Cloudinary or S3 storage, and admin library/rooms/users/stats screen using M1 moderation controls. Test expired tickets, private tracks and non-admin global uploads.

### 4. Assembly and handoff

Test a fresh seed, a byte-range seek, 10-second preview, search-to-queue-to-player flow, mobile layout and a clean client production build. Keep the existing Readme.md as the single README (a case-only Git rename to README.md is yours if needed). Compile setup, team roles, demo credentials, truthful feature status, architecture, URLs and limitations. Assemble each owner's Postman folders and event rows under docs/library, coordinate the 3–5 minute narrated end-to-end demo from PDF §6 using M2's sync proof, and record working deployment URLs or verified local setup. Report only actions and assets verified.

## Acceptance and handoff

As part of the team seed library, verify ten playable tracks in your assigned batch (31–40). Each member records source, artist, cover rights, licence, attribution and verified audio reference in `docs/library/tracks.md`. Coordinate genre coverage and duplicates before sourcing. M4 imports the four batches into the seed and MUSIC.md.

Work through one milestone at a time. For each, deliver a working increment and an acceptance check, then have the contributor review the diff and commit it under their own account. Across the four milestones include automated success, denial/failure and recovery or concurrency cases, plus an integrated check with real services. Validate applicable forms and API/socket inputs, loading/empty/error/success states, keyboard use and mobile layout. Review one teammate's milestone diff and give one viva-ready demo. Log the exact checks run, observed outcomes and anything needing a teammate or physical device. Compare planned and actual effort at the midpoint so the team can rebalance before the final merge.
