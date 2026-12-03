# Queue and community integration

Mount createFeature({db,ports}) using a connected Mongoose Connection as db. Merge roomFields into the Room schema. Call register({router,io}) once and await ready() during startup to initialize indexes. Mount the router below /api/v1 after bearer authentication populates req.user.id. M1 joins sockets to the room code and sets socket.data.userId and socket.data.roomCode from authenticated state. Clear roomCode on leave. Publish membership changes after commit; on shutdown/disconnect record presence departures so listening intervals end. Use EVERYONE for listener additions and member.muted for the host mute flag.

The room mutation runner returns the callback's value and awaits each effect in commit order. Export this feature's ports as ctx.ports.community. M2 calls takeNext under the lock and publishes the resulting queue; pass reason SKIP or VOTE_SKIP to mark a skipped item in history. Call onPlaybackCommitted for every playback change. M1 calls reconcileSkip with the same draft when settings or membership change. Stats derive from committed playback and distinct presence events. A missed departure during an unclean server shutdown can overstate an open listening interval. Reconcile presence for restored rooms during startup.

Mount Queue, Chat, Profile, RoomHistory and ReactionOverlay from the client feature index via the shared shell. The overlay needs a positioned parent above the player. The shell consumes room:snapshot and queue:updated by version and supplies the media.track resolver.

| Socket event | Input | Room broadcast |
|---|---|---|
| queue:add | trackId | queue:updated |
| queue:vote / queue:remove | itemId | queue:updated |
| queue:reorder | itemIds, baseVersion | queue:updated |
| skip:vote | currentItemId | skip:progress |
| chat:message | text (1–500 characters) | chat:message |
| reaction | emoji | reaction |

Socket callbacks return {success,data} or {success:false,error}. Voting sorts by votes, oldest addition and stable id. An explicit reorder persists until the next vote. Chat renders as React text. Chat and reactions each permit five sends per socket per five seconds.

## Demo

Join with two accounts, add a different song from each, vote for the second, then reconnect and compare both queues. Have a listener try to reorder and a DJ reorder successfully. Send a chat and a reaction. With four active members and a 60% threshold, cast three distinct skip votes, refresh history and compare the track contributor with the queue entry. Use the profile to check listening minutes while present and playing.

## Checks

Run Node's test runner against server/src/features/community/*.test.*. The integration harness needs express, mongoose, socket.io, socket.io-client and mongodb-memory-server. It uses real MongoDB and two socket clients, with test adapters for authentication, room serialization, media eligibility and playback advancement. The production shell supplies those adapters. The first integration run downloads a MongoDB binary. M1 owns the server dependency manifest.

Run `node --test docs/community/ui.test.cjs` with React, React DOM, jsdom and esbuild available to the test runner. The test mounts the real queue component, sends a vote and verifies rollback on a denied acknowledgement. The component bundle and this interaction test passed. The two-client MongoDB integration test, queue ordering test and skip threshold test also passed. Full-app browser verification depends on the team shell and room adapters.

Prompt used: build the third MERN feature and push its working milestones independently to main. The implementation adds community state transitions, realtime and REST adapters, React views and feature-owned test evidence.
