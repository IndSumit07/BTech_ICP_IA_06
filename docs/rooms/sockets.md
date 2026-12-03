# Member 1 · Rooms & Session Socket Events

All Socket.IO connections require a valid JWT in `handshake.auth.token`. Client events with acknowledgements return `{ success: true, data }` or `{ success: false, error: { code, message } }`.

| Direction | Event | Payload | Notes |
|---|---|---|---|
| Server → Client | `auth:ready` | `{ user: { id, name, role }, serverNow }` | Emitted on authenticated socket connection |
| Client → Server | `auth:whoami` | `{}` | Ack returns current authenticated user |
| Server → Client | `auth:revoked` | `{ code, message }` | Emitted before disconnecting revoked/banned sessions |
| Client → Server | `room:join` | `{ code }` | Auto-leaves any prior room, joins `code`, emits & acks `room:snapshot` |
| Client → Server | `room:leave` | `{}` | Leaves current room; removes member only when last tab disconnects |
| Server → Client | `room:snapshot` | `{ code, name, coverUrl, isPublic, status, hostId, settings, inviteCode, inviteUrl, members, activeUserIds, queue, playback, currentItem, serverNow }` | Emitted on join, settings/role changes, and host inheritance |
| Server → Client | `room:members` | `{ members }` | Broadcast to room `code` on membership/role/mute changes |
| Server → Client | `room:kicked` | `{ code, reason }` | Sent to evicted user sockets on kick |
| Server → Client | `room:banned` | `{ code, reason }` | Sent to banned user sockets; subsequent rejoins rejected (`403`) |
| Server → Client | `room:closed` | `{ code, reason }` | Sent to active room sockets when an admin closes the room |
