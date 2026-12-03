import { computePositionMs } from './state.js';

export function createPlaybackTimer({
  setTimer = (fn, ms) => {
    const handle = setTimeout(fn, ms);
    handle.unref?.();
    return handle;
  },
  clearTimer = (handle) => clearTimeout(handle),
  now = () => Date.now(),
} = {}) {
  const active = new Map();

  function clear(code) {
    const existing = active.get(code);
    if (!existing) return false;
    clearTimer(existing.handle);
    active.delete(code);
    return true;
  }

  function schedule(code, playback, onExpire) {
    clear(code);
    if (
      !code ||
      !playback ||
      !playback.isPlaying ||
      !playback.trackId ||
      !Number.isFinite(playback.durationMs) ||
      playback.durationMs <= 0
    ) {
      return null;
    }

    const expectedVersion = playback.version ?? 0;
    const currentPos = computePositionMs(playback, now());
    const remainingMs = Math.max(0, playback.durationMs - currentPos);

    const entry = { version: expectedVersion, handle: null };
    entry.handle = setTimer(() => {
      const current = active.get(code);
      if (!current || current.version !== expectedVersion) return;
      active.delete(code);
      if (typeof onExpire === 'function') {
        Promise.resolve(onExpire(code, expectedVersion)).catch(() => {});
      }
    }, remainingMs);

    active.set(code, entry);
    return { code, expectedVersion, remainingMs };
  }

  function restoreAll(roomsList, onExpire) {
    if (!Array.isArray(roomsList)) return 0;
    let count = 0;
    for (const room of roomsList) {
      if (room?.code && room?.playback?.isPlaying) {
        const scheduled = schedule(room.code, room.playback, onExpire);
        if (scheduled) count += 1;
      }
    }
    return count;
  }

  function clearAll() {
    for (const entry of active.values()) {
      clearTimer(entry.handle);
    }
    active.clear();
  }

  function has(code) {
    return active.has(code);
  }

  function size() {
    return active.size;
  }

  return { schedule, clear, restoreAll, clearAll, has, size };
}
