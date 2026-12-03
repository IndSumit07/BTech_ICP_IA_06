import { AsyncLocalStorage } from 'node:async_hooks';
import { httpError } from './security.js';

export function normalizeRoomCode(code) {
  if (typeof code !== 'string') return '';
  return code.trim().toUpperCase();
}

export function createRoomStore({ getRoomModel }) {
  const queues = new Map();
  const txStorage = new AsyncLocalStorage();
  const roomSockets = new Map(); // code -> Map<socketId, userId>
  const socketToRoom = new Map(); // socketId -> code

  function enqueue(code, task) {
    const prev = queues.get(code) || Promise.resolve();
    const run = prev.then(task, task);
    const cleanup = run.then(
      () => {
        if (queues.get(code) === cleanup) {
          queues.delete(code);
        }
      },
      () => {
        if (queues.get(code) === cleanup) {
          queues.delete(code);
        }
      }
    );
    queues.set(code, cleanup);
    return run;
  }

  async function mutate(code, fn) {
    const normalized = normalizeRoomCode(code);
    if (!normalized) {
      throw httpError(400, 'VALIDATION_ERROR', 'Room code is required');
    }

    const activeTx = txStorage.getStore();
    if (activeTx && activeTx.code === normalized) {
      const outcome = await fn(activeTx.draft);
      if (outcome && typeof outcome === 'object' && 'value' in outcome && Array.isArray(outcome.effects)) {
        activeTx.effects.push(...outcome.effects);
        return outcome.value;
      }
      return outcome;
    }

    return enqueue(normalized, async () => {
      const Room = getRoomModel();
      const draft = await Room.findOne({ code: normalized });
      if (!draft) {
        throw httpError(404, 'NOT_FOUND', 'Room not found');
      }

      const effects = [];
      let value;
      await txStorage.run({ code: normalized, draft, effects }, async () => {
        const outcome = await fn(draft);
        if (outcome && typeof outcome === 'object' && 'value' in outcome && Array.isArray(outcome.effects)) {
          value = outcome.value;
          effects.push(...outcome.effects);
        } else {
          value = outcome;
        }
      });

      await draft.save();

      for (const effect of effects) {
        if (typeof effect === 'function') {
          await effect();
        }
      }

      return value;
    });
  }

  async function read(code) {
    const normalized = normalizeRoomCode(code);
    if (!normalized) {
      throw httpError(400, 'VALIDATION_ERROR', 'Room code is required');
    }

    const activeTx = txStorage.getStore();
    if (activeTx && activeTx.code === normalized) {
      return activeTx.draft;
    }

    return enqueue(normalized, async () => {
      const Room = getRoomModel();
      const room = await Room.findOne({ code: normalized });
      if (!room) {
        throw httpError(404, 'NOT_FOUND', 'Room not found');
      }
      return room;
    });
  }

  function trackSocketJoin(code, socketId, userId) {
    const normalized = normalizeRoomCode(code);
    if (!normalized || !socketId || !userId) return;

    const existingCode = socketToRoom.get(socketId);
    if (existingCode && existingCode !== normalized) {
      trackSocketLeave(existingCode, socketId);
    }

    let members = roomSockets.get(normalized);
    if (!members) {
      members = new Map();
      roomSockets.set(normalized, members);
    }
    members.set(socketId, String(userId));
    socketToRoom.set(socketId, normalized);
  }

  function trackSocketLeave(code, socketId) {
    const normalized = normalizeRoomCode(code) || socketToRoom.get(socketId);
    if (!normalized || !socketId) return null;

    const members = roomSockets.get(normalized);
    if (members) {
      members.delete(socketId);
      if (members.size === 0) {
        roomSockets.delete(normalized);
      }
    }
    if (socketToRoom.get(socketId) === normalized) {
      socketToRoom.delete(socketId);
    }
    return normalized;
  }

  function getSocketRoom(socketId) {
    return socketToRoom.get(socketId) || null;
  }

  function activeIds(code) {
    const normalized = normalizeRoomCode(code);
    const members = roomSockets.get(normalized);
    if (!members) return [];
    return [...new Set(members.values())];
  }

  function socketCount(code) {
    const normalized = normalizeRoomCode(code);
    return roomSockets.get(normalized)?.size || 0;
  }

  return {
    mutate,
    read,
    trackSocketJoin,
    trackSocketLeave,
    getSocketRoom,
    activeIds,
    socketCount,
  };
}
