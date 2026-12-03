export function computeOffsetSample({ t0, serverNow, t3 }) {
  if (
    typeof t0 !== 'number' ||
    typeof serverNow !== 'number' ||
    typeof t3 !== 'number' ||
    !Number.isFinite(t0) ||
    !Number.isFinite(serverNow) ||
    !Number.isFinite(t3)
  ) {
    return null;
  }
  const rtt = Math.max(0, t3 - t0);
  const offset = serverNow - (t0 + rtt / 2);
  return { t0, t3, rtt, offset };
}

export function selectMedianOffset(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return 0;
  const valid = samples.filter((s) => s && Number.isFinite(s.rtt) && Number.isFinite(s.offset));
  if (valid.length === 0) return 0;

  const lowest = [...valid].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
  const offsets = lowest.map((s) => s.offset).sort((a, b) => a - b);
  const mid = Math.floor(offsets.length / 2);
  if (offsets.length % 2 === 1) {
    return offsets[mid];
  }
  return (offsets[mid - 1] + offsets[mid]) / 2;
}

export function createClockSync({
  socket,
  now = () => Date.now(),
  setIntervalFn = (fn, ms) => setInterval(fn, ms),
  clearIntervalFn = (id) => clearInterval(id),
  sampleCount = 6,
  refreshIntervalMs = 30_000,
  onSync,
} = {}) {
  let offsetMs = 0;
  let lastRttMs = 0;
  let syncing = false;
  let intervalId = null;

  function pingOnce() {
    return new Promise((resolve) => {
      if (!socket || typeof socket.emit !== 'function') {
        resolve(null);
        return;
      }
      const t0 = now();
      let settled = false;

      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (typeof socket.off === 'function') {
          socket.off('time:pong', onPong);
        }
        const t3 = now();
        const data = payload?.data ?? payload;
        if (!data || data.t0 !== t0) {
          resolve(null);
          return;
        }
        resolve(computeOffsetSample({ t0, serverNow: data.serverNow, t3 }));
      };

      const onPong = (payload) => {
        if (payload?.t0 === t0) finish(payload);
      };

      if (typeof socket.on === 'function') {
        socket.on('time:pong', onPong);
      }

      const timeout=setTimeout(()=>finish(null),1500);
      socket.emit('time:ping', { t0 }, (ack) => {
        if (ack?.success && ack?.data) {
          finish(ack.data);
        }
      });
    });
  }

  async function syncNow() {
    if (syncing || !socket) return { offsetMs, samples: [] };
    syncing = true;
    try {
      const samples = [];
      for (let i = 0; i < sampleCount; i += 1) {
        const sample = await pingOnce();
        if (sample) samples.push(sample);
      }
      if (samples.length > 0) {
        offsetMs = selectMedianOffset(samples);
        lastRttMs = Math.min(...samples.map((s) => s.rtt));
        onSync?.({ offsetMs, lastRttMs, samples });
      }
      return { offsetMs, lastRttMs, samples };
    } finally {
      syncing = false;
    }
  }

  function getServerNow() {
    return now() + offsetMs;
  }

  function getOffsetMs() {
    return offsetMs;
  }

  function start() {
    stop();
    intervalId = setIntervalFn(() => syncNow(), refreshIntervalMs);
    return syncNow();
  }

  function stop() {
    if (intervalId !== null) {
      clearIntervalFn(intervalId);
      intervalId = null;
    }
  }

  function handleVisibilityChange(visibilityState) {
    if (visibilityState === 'visible') {
      return syncNow();
    }
    return Promise.resolve({ offsetMs, samples: [] });
  }

  function handleReconnect() {
    return syncNow();
  }

  return {
    syncNow,
    getServerNow,
    getOffsetMs,
    start,
    stop,
    handleVisibilityChange,
    handleReconnect,
  };
}
