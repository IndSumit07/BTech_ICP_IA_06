# Member 3 · Shared queue, votes and room activity

Use this file as the starting prompt for member 3's AI session. Work on main using the milestone publishing steps in the team contract.

You own Q-1, the voting/queue half of Q-2, SOC-1 and HIST-1. Give every joined device the same queue and make it possible to see who contributed each track.

## MERN implementation

Build your assigned part of the complete MERN application using MongoDB with Mongoose, Express on Node.js, React with Vite, and Socket.IO for live events. Route queue edits and skip ballots through the serialized Node.js room mutation, store chat and history in MongoDB, expose stats via Express and render the live results in React. Supporting npm packages are allowed. Coordinate manifest and lockfile changes with M1 (server) or M4 (client). Use the shared environment keys in TEAM-CONTRACT.md.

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

Edit only M3 paths. Put additional private helpers, styles and tests inside your own feature directories. For shared paths the named owner applies changes. Place your test evidence, handoff notes and actual prompt excerpts in `docs/community/`. Keep the four assignment files read-only during implementation.

## Four deliverables

### 1. Shared queue

Implement add, toggle vote once per user, remove own, DJ/host remove any, and accessible DJ drag/reorder. Enforce whoCanAdd and current roles. Check every track against the library. Sort by votes descending then addedAt ascending, stable id last. For explicit DJ reorder persist an override order, publish the whole ordered list, and return to voting order on the next vote as specified in the team contract. Render optimistic votes with rollback and server reconciliation.

### 2. Skip voting and concurrency

Deduplicate votes per active member and track occurrence. Compute ceil(activeMemberCount×skipThresholdPct/100), emit skip:progress and invoke the playback advance port exactly once at threshold within the same room mutation. Reconcile departed members and new settings. Clear votes on track change. Provide a synchronous takeNext(draft) port to M2. Test 3-of-4 at 60%, repeat votes, simultaneous votes, two tabs, and an empty queue.

### 3. Social and activity

Implement escaped chat, profanity filtering, host mute enforcement, rate-limited floating emoji reactions (two seconds over cover), and message TTL seven days. Record track starts, contributor and skipped status. Provide room history and /users/me/stats for rooms joined, top tracks and minutes listened. Count actual joined playing intervals, deduplicating tabs and repeat events. Supply Profile, Chat, Queue, RoomHistory and ReactionOverlay components. Use M1's membership/presence changes and M2's committed transitions for history and stats.

### 4. Multi-user proof

Add automated integration checks for concurrent queue edits, stale versions, unauthorized reorder, duplicate votes, chat mute and idempotent track-history recording. Demonstrate two clients converging after a reconnect, voting a song to the top, skip at threshold, and attribution in history. Deliver REST collection entries and socket documentation for your own endpoints/events, plus a short explanation of the queue ordering rule.

## Acceptance and handoff

As part of the team seed library, verify ten playable tracks in your assigned batch (21–30). Each member records source, artist, cover rights, licence, attribution and verified audio reference in `docs/community/tracks.md`. Coordinate genre coverage and duplicates before sourcing. M4 imports the four batches into the seed and MUSIC.md.

Work through one milestone at a time. For each, deliver a working increment and an acceptance check, then have the contributor review the diff and commit it under their own account. Across the four milestones include automated success, denial/failure and recovery or concurrency cases, plus an integrated check with real services. Validate applicable forms and API/socket inputs, loading/empty/error/success states, keyboard use and mobile layout. Review one teammate's milestone diff and give one viva-ready demo. Log the exact checks run, observed outcomes and anything needing a teammate or physical device. Compare planned and actual effort at the midpoint so the team can rebalance before the final merge.
