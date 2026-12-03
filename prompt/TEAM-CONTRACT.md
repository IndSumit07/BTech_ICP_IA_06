# PS06 team contract

Read this alongside your numbered prompt. This is the team's proposed implementation agreement for four contributors. The source is the 17-page PS06 “Spotify Jam — Listen Together in Sync” exam brief. Requirement IDs and priorities come from §7, screens/transport from §§9–10, data and edge cases from §§11–12, security from §14 and submission evidence from §§19–20. Route composition, code ownership, interface signatures, bearer tokens and implementation choices below are team decisions.

## MERN runtime and environment

Build one complete application with a React/Vite client, an Express API and Socket.IO on the same Node.js HTTP server, and a MongoDB database accessed through Mongoose. Additional npm libraries are allowed where they serve an assigned feature. For example, use bcrypt and jsonwebtoken for auth, Zod for validation, and multer, music-metadata and Cloudinary for licensed uploads. Each manifest owner installs the chosen dependencies and commits the matching npm lockfile.

On a fresh checkout copy each side’s .env.example to .env in the same directory and fill the blank values locally. Preserve existing local values. M1 loads server/.env before validating configuration and connecting to MongoDB. M4 reads public client settings with import.meta.env. Keep database and signing credentials entirely on the server.

| File | Keys and use |
|---|---|
| server/.env | PORT, CLIENT_URL, MONGO_URI, JWT_SECRET, CLOUDINARY_URL, STREAM_URL_TTL_SEC. Require the database URI and signing secret at startup. Report missing upload configuration when uploads are used. |
| client/.env | VITE_API_BASE_URL includes /api/v1. VITE_SOCKET_URL is the server origin. For phone tests, use reachable origins and configure the server to allow the actual client origin. |

Each manifest owner provides npm run dev and npm test in their directory. M1 also provides npm run seed and M4 provides npm run build. For integrated acceptance, start MongoDB, seed, run both dev servers and exercise the real authenticated flows from two browsers. Restart the server and verify persisted room, queue and history data. Record the three-device timing measurement separately.

## Start together

1. Start each contributor's local main from origin/main. M1 lands the server skeleton and M4 the client skeleton early. They own all dependencies, lockfiles, scripts and configuration on their respective sides. Share needed dependencies with the appropriate owner in the first milestone. Use each contributor’s own Git account. Commit each tested milestone on local main, staging only owned paths. Fetch origin, rebase unpublished commits onto origin/main and push normally. If another contributor pushes first, repeat the fetch/rebase and rerun affected checks. Resolve overlaps with the file owner and never force-push main.
2. M2 and M3 can implement pure state transitions, clock math and fixtures immediately. All four can use test-only doubles implementing the ports below until composition lands. Sync with the common baseline, then test real React → Express/Socket.IO → MongoDB flows. Keep doubles out of production.
3. Follow one full-stack modular monolith: React/Vite, JavaScript ESM, Node/Express, Socket.IO and MongoDB/Mongoose. Use one server process for the exam deployment with one room writer, one client socket per session and one database. Keep dependencies between features in the two composition points. Only the owners edit their public modules, schemas, docs and config. Send interface change proposals to the consumer and owner before implementation.
4. Each member has **four reviewed milestones**, four substantive commits (one per milestone, allowing additional genuine working commits), one feature demo, one peer review and the same quality gate. Review in a ring: M1 → M2 → M3 → M4 → M1. Estimate time at kickoff and check it after milestone two. Move a self-contained subtask and its exclusive path by agreement if effort diverges. Count accepted work and evidence, avoiding artificial commit splitting. Each contributor captures dated prompts actually used, the result, tests and limitations under their own docs path.

## HTTP and identity

Divide catalogue verification into four batches of ten tracks. Each owner checks their batch in their own docs directory; M4 imports them and verifies the final catalogue spans five genres. For equal visible contributions, preserve four separately accepted milestone commits per author on the default branch. If a milestone took several working commits, consolidate only that milestone locally before the first push. Verify authorship and milestone counts in the merged history.

- All REST routes below are relative to `/api/v1`. Use `Authorization: Bearer <accessToken>` and Socket.IO handshake `auth: {token}`. The server derives userId and room role. One joined room per socket, leave the old one on switching. Derive active membership from distinct users across live sockets. ADMIN is a platform permission, room commands require a room role.
- Success JSON is `{success:true,data,message?}`. Errors use `{success:false,error:{code,message,details?}}`. Use 201 for creates and appropriate 400/401/403/404/409/429 status codes. Other success responses use 200, except media byte ranges. Lists accept page, limit, sort and search and return `{items,page,limit,total,totalPages}`. Validate client forms and server inputs, escape user content and suppress stack traces in responses.
- M1 owns POST /auth/register, /auth/login, /auth/logout, POST /rooms, GET /rooms/public, GET /rooms/:code, PATCH /rooms/:code/settings, member moderation and admin room/user operations. M3 owns GET /rooms/:code/history and /users/me/stats. M4 owns GET /tracks, GET /tracks/:id/stream and POST /admin/tracks. M4's extensions are a scoped POST /tracks/:id/ticket and host-only POST /rooms/:code/tracks. The ticket endpoint checks identity, room membership and private track visibility; return a short-lived URL for native audio requests. Allow authenticated, bounded previews from the accessible catalogue. Tickets for previews must only expose preview audio.
- At all feature boundaries use string ids and epoch milliseconds. Public track metadata is `{id,title,artist,coverUrl,durationMs,genre,moods,licence,attribution}`. Queue items use `{id,trackId,addedBy,votes,addedAt}`, with votes an array of user ids. Member views use `{userId,name,role,joinedAt}` with HOST, DJ or LISTENER. Keep raw storage URLs and credentials server-side.

## Server integration

Each `server/src/features/<name>/index.js` exports `createFeature(ctx)` returning an object with `register({router,io})`, `ports` and optionally `seed()`. Each may export `roomFields`, a plain Mongoose schema-definition fragment. M1 composes explicit imports in `compose.js`, merges disjoint fields before compiling the Room model, registers HTTP and socket handlers once and resolves named ports via `ctx.ports` at call time. Only domain owners write their fields. M1 owns membership/settings/status; M2 owns playback/current item; M3 owns queue/queueVersion/skip ballots. M4 owns Track. Tests live within each owned feature or its docs directory as appropriate.

| Provider | Interface at ctx.ports | Agreement |
|---|---|---|
| M1 rooms | rooms.mutate(code, fn), rooms.read(code) | Serialize by room. Pass one fresh Room draft to the callback, validate current access under the lock, save once and release. Callback returns a result and post-commit effects via `{value,effects}`; execute effects in commit order only after a successful save. Nested feature calls receive the same draft. |
| M1 rooms | rooms.requireMember(draft,userId), rooms.requireDJ(draft,userId), rooms.activeIds(code) | First two return the current member or throw a role-aware error. activeIds returns distinct live user ids. Membership/setting changes call community.reconcileSkip on the same draft. Publish committed presence changes to community for interval accounting. |
| M4 library | library.getPlayable(trackId,code) | Return a promise of public track metadata after checking active status, room visibility and stored licence. Reject an unavailable track. Seed uses the same public identifiers as live queries. |
| M3 community | community.takeNext(draft), community.queueView(draft), community.reconcileSkip(draft,effects) | takeNext removes one head, increments queueVersion on change and returns the item or null. queueView returns {items,version}. Clear old ballots on each advance. A manual reorder supplies a full permutation of current IDs and baseVersion; stale lists conflict. Keep manual order across removals, append new items, and resume vote/time/id ordering on the next vote. |
| M2 playback | playback.advance(draft,{reason,expectedVersion},effects), playback.view(draft) | Sole advance implementation for PLAY from idle, manual SKIP, threshold or timer. Guard version, use takeNext, look up playable metadata, skip deactivated entries, increment playback version and enqueue a single committed state/queue publication. Empty queue becomes idle. Return a promise; callers await it inside their existing mutation. |
| M3 community | community.onPlaybackCommitted(change), community.onPresenceCommitted(change) | M2 supplies {code,previous,current,previousItem,currentItem,reason,at}; M1 supplies {code,activeUserIds,at}. Use playback version/room id for idempotent history and track starts. Carry contributor from the queue item. Track listening only while present and playing. |

M2 persists a track occurrence key (the dequeued item id) and current contributor next to playback so SEEK/PAUSE do not erase attribution or reset skip ballots. Each timer captures its expected playback version. A skip request targets the observed version to avoid skipping the following track on retries/races. When commands change state, update from current server time and reschedule only the current version. Broadcast a consistent snapshot on rejoin and clear old subscriptions on room change.

## Socket contract

Client events with a response use acknowledgements in the REST envelope format; events listed as replies are emitted as well. Resolve the code from joined socket state after room:join. Server pushes are scoped to authorized members of that room. Use separate playback and queue versions and ignore stale updates from either stream.

| Owner | Incoming event and data | Reply / broadcast |
|---|---|---|
| M1 | room:join {code}, room:leave {} | room:snapshot {code,members,settings,queue,playback,currentItem,serverNow}; queue is {items,version}, currentItem is a queue item or null. room:members {members} on membership changes. |
| M2 | time:ping {t0} | time:pong {t0,serverNow} to sender |
| M2 | playback:command {action,positionMs?,expectedVersion} | playback:state {trackId,isPlaying,positionMs,updatedAtServer,version,currentItem}; currentItem is an additive field for attribution. Actions PLAY, PAUSE, SEEK, SKIP. |
| M2 | client:drift {driftMs} | Every 5 s. Host-only drift:update {userId,driftMs}. |
| M3 | queue:add {trackId}, queue:vote or queue:remove {itemId}, queue:reorder {itemIds,baseVersion} | queue:updated {items,version} in server order |
| M3 | skip:vote {currentItemId} | skip:progress {votes,needed}; recheck occurrence under the room lock |
| M3 | chat:message {text}, reaction {emoji} | chat:message {id,userId,text,at} or reaction {userId,emoji,at} |
 
## Client integration

M4 owns routing, shared state and the responsive room layout. M1 exports Auth, Home, Members and AdminModeration; M2 exports Player; M3 exports Queue, Chat, Profile, RoomHistory and ReactionOverlay; M4 exports Library, TrackPicker and Admin. Use named exports from each client feature's index.js. The shell mounts ReactionOverlay in a positioned wrapper with Player and TrackPicker beside Queue. Home mounts room creation/join, admin mounts AdminModeration, room mounts Members and RoomHistory. M4 mounts the route modules only in the composition layer.

Every exported component receives `{session,api,socket,room,media,navigate,onSessionChange}`. Session is null or `{token,user:{id,name,role}}`; room is null outside the room or the latest joined snapshot. `api(path,{method,body}?)` prefixes /api/v1, attaches auth, returns unwrapped data and throws a structured error. `media.track(id)` returns a promise for accessible public metadata; `media.url(id,{code,preview})` returns a promise for an authorized URL. `navigate(path)` changes route; `onSessionChange(sessionOrNull)` updates auth and reconnects the socket. M4's provider folds playback:state, queue:updated and room:members into the snapshot, updating currentItem alongside playback. On role/settings changes M1 pushes a fresh snapshot. M2 owns the audio element, drift telemetry and local gesture state. M3 owns social event subscriptions. Feature components consume props and injected ports without importing another feature's internals.

## Shipping check

Implement P0 first, then P1. Optional P2 visualiser and mood recommendations require team agreement after the required demo works. Use legal audio, original branding and traceable evidence. Each member contributes their actual feature test results, REST requests, event rows and one demo segment. Three-device proof is a physical test; distinguish measured results from automated clock simulations. The final team walkthrough covers invite → clock sync → play and recover drift → add/vote → grant DJ and seek → late join → threshold skip and history. M4 assembles the README, REST collection and socket docs; M1 compiles PROMPTS.md. Use fresh-clone setup, per-role demo accounts and a short narrated recording. Keep the original exam PDF with the team.
