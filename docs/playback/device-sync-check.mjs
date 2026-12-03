/**
 * Repeatable physical-device / multi-client timing check script.
 * Usage (once server + socket.io-client are running):
 *   node docs/playback/device-sync-check.mjs http://localhost:4000 <JWT_TOKEN> <ROOM_CODE>
 */
import { createClockSync } from '../../client/src/features/playback/clock.js';
import { expectedPositionMs } from '../../client/src/features/playback/drift.js';

const [serverUrl, token, roomCode] = process.argv.slice(2);
if (!serverUrl || !token || !roomCode) {
  console.log('Usage: node docs/playback/device-sync-check.mjs <SERVER_URL> <JWT_TOKEN> <ROOM_CODE>');
  process.exit(0);
}

const { io } = await import('socket.io-client');
const socket = io(serverUrl, { auth: { token } });

socket.on('connect', async () => {
  const clock = createClockSync({ socket });
  const sync = await clock.syncNow();
  console.log(`[sync] offset=${sync.offsetMs}ms minRtt=${sync.lastRttMs}ms`);

  socket.emit('room:join', { code: roomCode }, (res) => {
    if (!res?.success) {
      console.error('room:join failed:', res?.error);
      process.exit(1);
    }
    let playback = res.data.playback;
    socket.on('playback:state', (next) => {
      playback = next;
    });

    const samples = [];
    const timer = setInterval(() => {
      const serverNow = clock.getServerNow();
      const expected = expectedPositionMs(playback, serverNow);
      samples.push({ at: serverNow, expectedMs: expected, version: playback?.version });
      console.log(`[sample ${samples.length}/60] expected=${expected}ms v=${playback?.version}`);
      if (samples.length >= 60) {
        clearInterval(timer);
        clock.stop();
        socket.disconnect();
        console.log('Completed 60s observation window.');
      }
    }, 1000);
  });
});
