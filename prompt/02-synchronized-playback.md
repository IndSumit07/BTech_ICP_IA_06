# Member 2 · Synchronized playback and drift correction

Use this file as the starting prompt for member 2's AI session. Work on main using the milestone publishing steps in the team contract.

You own SYNC-1 through SYNC-5, the timer half of Q-2 and the client preload in Q-3. The output is a player a listener can hear and a drift reading the examiner can verify on real devices.

## MERN implementation

Build your assigned part of the complete MERN application using MongoDB with Mongoose, Express on Node.js, React with Vite, and Socket.IO for live events. Run the authoritative player and track-end timer in Node.js, persist versioned room playback through Mongoose, and use Socket.IO to synchronize the React audio player. Supporting npm packages are allowed. Coordinate manifest and lockfile changes with M1 (server) or M4 (client). Use the shared environment keys in TEAM-CONTRACT.md.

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

Edit only M2 paths. Put additional private helpers, styles and tests inside your own feature directories. For shared paths the named owner applies changes. Place your test evidence, handoff notes and actual prompt excerpts in `docs/playback/`. Keep the four assignment files read-only during implementation.

## Four deliverables

### 1. Server playback state

Implement the pure transition reducer, initial state, role-checked playback:command, time:ping/pong and versioned playback:state. Account for elapsed playing time before pausing, clamp seek to duration, and serialize DJ actions through the shared room store. On first PLAY with an idle player, claim the queue head. Do the same on SKIP and guarded track end, record added-by attribution and history through M3's hooks. Invalidate stale timers on pause/seek/skip and restore timers for active rooms on server restart.

### 2. Clock and drift

Collect six ping/pong samples, compute RTT=t3−t0 and offset=serverNow−(t0+RTT/2), then take the median offset of the three lowest RTTs. Refresh every 30 seconds and on tab return/reconnect. Each second compare audio.currentTime×1000 to expected server position. For |drift|>500 ms seek, for 60<|drift|≤500 use 0.97× when ahead or 1.03× when behind, otherwise restore 1×. Test boundaries, offset minutes off, paused time, stale states and buffering with a fake clock.

### 3. Player and recovery

Implement the room player, cover, title/artist/licence, added-by, progress, role-aware transport and an accessible Tap to start listening overlay. Recompute on media readiness and gesture so a late join catches up within two seconds under demo conditions. Measure start latency, recover after stalls/visibility changes and clean up timers/listeners on unmount or track changes. Show the actual signed drift locally (green <100, amber <300, red otherwise in absolute ms) and host telemetry every five seconds. Use M4's authorized media resolver. Preload the next song 15 seconds before end (P1) and discard outdated preloads.

### 4. Timing proof

Supply deterministic reducer/clock tests, a Socket.IO integration check and a repeatable physical-device script under docs/playback. Verify simultaneous DJ actions and timer-versus-skip races advance once. Record or request actual hardware evidence from the team: one laptop and two phones for 60 seconds, one joining mid-song, visible drift <150 ms. Report measured values and equipment, or mark the physical run pending. Provide the timing segment of the demo and explain an ahead/behind correction.

## Acceptance and handoff

As part of the team seed library, verify ten playable tracks in your assigned batch (11–20). Each member records source, artist, cover rights, licence, attribution and verified audio reference in `docs/playback/tracks.md`. Coordinate genre coverage and duplicates before sourcing. M4 imports the four batches into the seed and MUSIC.md.

Work through one milestone at a time. For each, deliver a working increment and an acceptance check, then have the contributor review the diff and commit it under their own account. Across the four milestones include automated success, denial/failure and recovery or concurrency cases, plus an integrated check with real services. Validate applicable forms and API/socket inputs, loading/empty/error/success states, keyboard use and mobile layout. Review one teammate's milestone diff and give one viva-ready demo. Log the exact checks run, observed outcomes and anything needing a teammate or physical device. Compare planned and actual effort at the midpoint so the team can rebalance before the final merge.
