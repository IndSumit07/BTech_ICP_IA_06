export const PLAYBACK_ACTIONS = new Set(['PLAY', 'PAUSE', 'SEEK', 'SKIP']);

export function createPlaybackError(status, code, message, details) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  if (details !== undefined) err.details = details;
  return err;
}

export function createInitialPlayback() {
  return {
    trackId: null,
    isPlaying: false,
    positionMs: 0,
    durationMs: 0,
    updatedAtServer: 0,
    version: 0,
  };
}

export const roomFields = {
  playback: {
    trackId: { type: String, default: null },
    isPlaying: { type: Boolean, default: false },
    positionMs: { type: Number, default: 0 },
    durationMs: { type: Number, default: 0 },
    updatedAtServer: { type: Number, default: 0 },
    version: { type: Number, default: 0 },
  },
  currentItem: {
    type: Object,
    default: null,
  },
};

export function clampPositionMs(positionMs, durationMs) {
  if (!Number.isFinite(positionMs) || positionMs < 0) return 0;
  if (Number.isFinite(durationMs) && durationMs > 0) {
    return Math.min(positionMs, durationMs);
  }
  return positionMs;
}

export function computePositionMs(playback, nowMs) {
  if (!playback || !playback.trackId) return 0;
  const base = Number.isFinite(playback.positionMs) ? playback.positionMs : 0;
  if (!playback.isPlaying) return clampPositionMs(base, playback.durationMs);
  const elapsed = Math.max(0, nowMs - (playback.updatedAtServer || nowMs));
  return clampPositionMs(base + elapsed, playback.durationMs);
}

export function viewPlayback(draft) {
  const pb = draft?.playback ?? createInitialPlayback();
  return {
    trackId: pb.trackId ?? null,
    isPlaying: Boolean(pb.isPlaying),
    positionMs: Number.isFinite(pb.positionMs) ? pb.positionMs : 0,
    updatedAtServer: Number.isFinite(pb.updatedAtServer) ? pb.updatedAtServer : 0,
    version: Number.isFinite(pb.version) ? pb.version : 0,
    currentItem: draft?.currentItem ?? null,
  };
}

export function assertExpectedVersion(playback, expectedVersion) {
  if (expectedVersion === undefined || expectedVersion === null) return;
  const currentVersion = playback?.version ?? 0;
  if (expectedVersion !== currentVersion) {
    throw createPlaybackError(
      409,
      'VERSION_CONFLICT',
      `Playback version mismatch: expected ${expectedVersion}, got ${currentVersion}`,
      { expectedVersion, currentVersion }
    );
  }
}

export function reducePlayback(playback, command, nowMs) {
  const current = playback ?? createInitialPlayback();
  const { action, positionMs, expectedVersion } = command ?? {};

  if (!PLAYBACK_ACTIONS.has(action)) {
    throw createPlaybackError(400, 'INVALID_ACTION', `Unsupported playback action: ${action}`);
  }

  assertExpectedVersion(current, expectedVersion);

  if (action === 'PLAY') {
    if (!current.trackId) {
      throw createPlaybackError(409, 'NO_ACTIVE_TRACK', 'Cannot PLAY without an active track');
    }
    if (current.isPlaying) {
      return { playback: current, changed: false };
    }
    return {
      changed: true,
      playback: {
        ...current,
        isPlaying: true,
        updatedAtServer: nowMs,
        version: current.version + 1,
      },
    };
  }

  if (action === 'PAUSE') {
    if (!current.trackId || !current.isPlaying) {
      return { playback: current, changed: false };
    }
    const nextPos = computePositionMs(current, nowMs);
    return {
      changed: true,
      playback: {
        ...current,
        isPlaying: false,
        positionMs: nextPos,
        updatedAtServer: nowMs,
        version: current.version + 1,
      },
    };
  }

  if (action === 'SEEK') {
    if (!current.trackId) {
      throw createPlaybackError(409, 'NO_ACTIVE_TRACK', 'Cannot SEEK when player is idle');
    }
    if (typeof positionMs !== 'number' || !Number.isFinite(positionMs) || positionMs < 0) {
      throw createPlaybackError(400, 'INVALID_POSITION', 'positionMs must be a non-negative finite number');
    }
    const clamped = clampPositionMs(positionMs, current.durationMs);
    return {
      changed: true,
      playback: {
        ...current,
        positionMs: clamped,
        updatedAtServer: nowMs,
        version: current.version + 1,
      },
    };
  }

  throw createPlaybackError(400, 'UNHANDLED_ACTION', `Action ${action} must be handled via advance`);
}
