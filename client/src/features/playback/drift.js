export const HARD_SEEK_THRESHOLD_MS = 500;
export const RATE_ADJUST_THRESHOLD_MS = 60;
export const RATE_AHEAD = 0.97;
export const RATE_BEHIND = 1.03;

export function expectedPositionMs(playback, serverNowMs) {
  if (!playback || !playback.trackId) return 0;
  const base = Number.isFinite(playback.positionMs) ? playback.positionMs : 0;
  if (!playback.isPlaying) return Math.max(0, base);
  const updatedAt = Number.isFinite(playback.updatedAtServer) ? playback.updatedAtServer : serverNowMs;
  const elapsed = Math.max(0, serverNowMs - updatedAt);
  return Math.max(0, base + elapsed);
}

export function computeDriftMs(audioCurrentTimeSec, playback, serverNowMs) {
  if (!playback || !playback.trackId) return 0;
  const actualMs = Number.isFinite(audioCurrentTimeSec) ? audioCurrentTimeSec * 1000 : 0;
  const expectedMs = expectedPositionMs(playback, serverNowMs);
  return Math.round(actualMs - expectedMs);
}

export function decideCorrection(driftMs, { isPlaying = true, isBuffering = false } = {}) {
  if (!isPlaying || isBuffering || !Number.isFinite(driftMs)) {
    return { mode: 'NONE', rate: 1, seek: false };
  }
  const absDrift = Math.abs(driftMs);
  if (absDrift > HARD_SEEK_THRESHOLD_MS) {
    return { mode: 'SEEK', rate: 1, seek: true };
  }
  if (absDrift > RATE_ADJUST_THRESHOLD_MS) {
    return {
      mode: 'RATE',
      rate: driftMs > 0 ? RATE_AHEAD : RATE_BEHIND,
      seek: false,
    };
  }
  return { mode: 'RESTORE', rate: 1, seek: false };
}

export function getDriftSeverity(driftMs) {
  const abs = Math.abs(Number.isFinite(driftMs) ? driftMs : 0);
  if (abs < 100) return 'green';
  if (abs < 300) return 'amber';
  return 'red';
}

export function isFreshPlaybackState(incoming, currentVersion) {
  if (!incoming || !Number.isFinite(incoming.version)) return false;
  if (!Number.isFinite(currentVersion)) return true;
  return incoming.version >= currentVersion;
}
