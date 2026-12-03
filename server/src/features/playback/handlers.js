import {
  PLAYBACK_ACTIONS,
  assertExpectedVersion,
  createInitialPlayback,
  createPlaybackError,
  reducePlayback,
  viewPlayback,
} from './state.js';

export function formatAckError(err) {
  return {
    success: false,
    error: {
      code: err?.code || 'PLAYBACK_ERROR',
      message: err?.message || 'Playback operation failed',
      ...(err?.details !== undefined ? { details: err.details } : {}),
    },
  };
}

export function createPlaybackService({ ports, timer, now = () => Date.now() }) {
  let ioRef = null;

  function setIo(io) {
    ioRef = io;
  }

  function emitToRoom(code, event, payload) {
    if (!ioRef || !code) return;
    ioRef.to(code).emit(event, payload);
  }

  async function emitHostDrift(code, payload) {
    if (!ioRef || !code) return;
    if (typeof ioRef.in === 'function') {
      const sockets = await ioRef.in(code).fetchSockets();
      for (const s of sockets) {
        if (s.data?.role === 'HOST') {
          s.emit('drift:update', payload);
        }
      }
      return;
    }
    ioRef.to(`host:${code}`).emit('drift:update', payload);
  }

  async function handleTimerExpire(code, expectedVersion) {
    const rooms = ports.rooms;
    if (!rooms) return;
    try {
      await rooms.mutate(code, async (draft) => {
        const effects = [];
        const currentVersion = draft.playback?.version ?? 0;
        if (currentVersion !== expectedVersion || !draft.playback?.isPlaying) {
          return { value: viewPlayback(draft), effects };
        }
        const value = await advance(draft, { reason: 'TIMER', expectedVersion }, effects);
        return { value, effects };
      });
    } catch (err) {
      if (err?.code === 'VERSION_CONFLICT') return;
    }
  }

  function scheduleRoomTimer(code, playback) {
    if (playback?.isPlaying && playback?.trackId && playback?.durationMs > 0) {
      timer.schedule(code, playback, handleTimerExpire);
    } else {
      timer.clear(code);
    }
  }

  async function advance(draft, { reason = 'ADVANCE', expectedVersion } = {}, effects = []) {
    assertExpectedVersion(draft.playback, expectedVersion);

    const community = ports.community;
    const library = ports.library;
    const previous = viewPlayback(draft);
    const previousItem = draft.currentItem ?? null;
    const prevVersion = draft.playback?.version ?? 0;

    let nextItem = null;
    let nextMeta = null;
    let queueChanged = false;

    while (community?.takeNext) {
      const candidate = community.takeNext(draft);
      if (!candidate) break;
      queueChanged = true;
      try {
        nextMeta = library?.getPlayable
          ? await library.getPlayable(candidate.trackId, draft.code)
          : { durationMs: 0 };
        nextItem = candidate;
        break;
      } catch {
        // Skip deactivated or unavailable track and continue to next item.
      }
    }

    const nowMs = now();
    if (nextItem) {
      draft.playback = {
        trackId: nextItem.trackId,
        isPlaying: true,
        positionMs: 0,
        durationMs: Number.isFinite(nextMeta?.durationMs) ? nextMeta.durationMs : 0,
        updatedAtServer: nowMs,
        version: prevVersion + 1,
      };
      draft.currentItem = nextItem;
    } else {
      draft.playback = {
        ...createInitialPlayback(),
        updatedAtServer: nowMs,
        version: prevVersion + 1,
      };
      draft.currentItem = null;
    }

    const current = viewPlayback(draft);
    const committedPlayback = { ...current, durationMs: draft.playback.durationMs };
    const queueSnapshot = queueChanged && community?.queueView ? community.queueView(draft) : null;

    effects.push(async () => {
      scheduleRoomTimer(draft.code, committedPlayback);
      emitToRoom(draft.code, 'playback:state', current);
      if (queueSnapshot) {
        emitToRoom(draft.code, 'queue:updated', queueSnapshot);
      }
      if (community?.onPlaybackCommitted) {
        await community.onPlaybackCommitted({
          code: draft.code,
          previous,
          current,
          previousItem,
          currentItem: current.currentItem,
          reason,
          at: nowMs,
        });
      }
    });

    return current;
  }

  async function handleCommand({ code, userId, payload }) {
    if (!code || !userId) {
      throw createPlaybackError(401, 'UNAUTHORIZED', 'Join a room before sending playback commands');
    }
    const { action, positionMs, expectedVersion } = payload ?? {};
    if (!PLAYBACK_ACTIONS.has(action)) {
      throw createPlaybackError(400, 'INVALID_ACTION', `Unsupported playback action: ${action}`);
    }
    if (
      expectedVersion !== undefined &&
      expectedVersion !== null &&
      (!Number.isInteger(expectedVersion) || expectedVersion < 0)
    ) {
      throw createPlaybackError(400, 'INVALID_VERSION', 'expectedVersion must be a non-negative integer');
    }

    return ports.rooms.mutate(code, async (draft) => {
      ports.rooms.requireDJ(draft, userId);
      const effects = [];

      if ((action === 'PLAY' && !draft.playback?.trackId) || action === 'SKIP') {
        const reason = action === 'SKIP' ? 'SKIP' : 'PLAY_FROM_IDLE';
        const value = await advance(draft, { reason, expectedVersion }, effects);
        return { value, effects };
      }

      const previous = viewPlayback(draft);
      const previousItem = draft.currentItem ?? null;
      const nowMs = now();
      const { playback: nextPb, changed } = reducePlayback(
        { ...viewPlayback(draft), durationMs: draft.playback.durationMs },
        { action, positionMs, expectedVersion },
        nowMs
      );

      if (!changed) {
        return { value: previous, effects };
      }

      draft.playback = nextPb;
      const current = viewPlayback(draft);
      const committedPlayback = { ...current, durationMs: draft.playback.durationMs };

      effects.push(async () => {
        scheduleRoomTimer(draft.code, committedPlayback);
        emitToRoom(draft.code, 'playback:state', current);
        if (ports.community?.onPlaybackCommitted) {
          await ports.community.onPlaybackCommitted({
            code: draft.code,
            previous,
            current,
            previousItem,
            currentItem: current.currentItem,
            reason: action,
            at: nowMs,
          });
        }
      });

      return { value: current, effects };
    });
  }

  function registerSocketHandlers(io) {
    setIo(io);

    io.on('connection', (socket) => {
      socket.on('time:ping', (payload, ack) => {
        const t0 = payload?.t0;
        if (typeof t0 !== 'number' || !Number.isFinite(t0)) {
          const errRes = formatAckError(
            createPlaybackError(400, 'INVALID_PING', 't0 must be a finite number')
          );
          if (typeof ack === 'function') ack(errRes);
          return;
        }
        const data = { t0, serverNow: now() };
        socket.emit('time:pong', data);
        if (typeof ack === 'function') ack({ success: true, data });
      });

      socket.on('playback:command', async (payload, ack) => {
        try {
          const code = socket.data?.roomCode;
          const userId = socket.data?.userId;
          const data = await handleCommand({ code, userId, payload });
          if (typeof ack === 'function') ack({ success: true, data });
        } catch (err) {
          if (typeof ack === 'function') ack(formatAckError(err));
        }
      });

      socket.on('client:drift', async (payload, ack) => {
        const code = socket.data?.roomCode;
        const userId = socket.data?.userId;
        const driftMs = payload?.driftMs;
        if (!code || !userId || typeof driftMs !== 'number' || !Number.isFinite(driftMs)) {
          const errRes = formatAckError(
            createPlaybackError(400, 'INVALID_DRIFT', 'Valid room membership and finite driftMs required')
          );
          if (typeof ack === 'function') ack(errRes);
          return;
        }
        await emitHostDrift(code, { userId, driftMs });
        if (typeof ack === 'function') ack({ success: true, data: { userId, driftMs } });
      });
    });
  }

  function restoreTimers(roomsList) {
    return timer.restoreAll(roomsList, handleTimerExpire);
  }

  return {
    advance,
    view: viewPlayback,
    handleCommand,
    handleTimerExpire,
    restoreTimers,
    registerSocketHandlers,
  };
}
