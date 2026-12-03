const SESSION_KEY = "pulsesync_session_v1";

function defaultBackendOrigin() {
  return window.location.origin === "https://pulse-sync-mu.vercel.app"
    ? "https://pulse-sync-k4q9.onrender.com"
    : window.location.origin;
}

export function getApiBase() {
  return (
    import.meta.env.VITE_API_BASE_URL || defaultBackendOrigin() + "/api/v1"
  ).replace(/\/+$/, "");
}

export function getSocketUrl() {
  return (import.meta.env.VITE_SOCKET_URL || defaultBackendOrigin()).replace(
    /\/+$/,
    "",
  );
}

export function resolveMediaUrl(rawUrl, apiBase = getApiBase()) {
  if (!rawUrl) return "";
  if (
    /^https?:\/\//i.test(rawUrl) ||
    rawUrl.startsWith("data:") ||
    rawUrl.startsWith("blob:")
  ) {
    return rawUrl;
  }
  try {
    const origin = new URL(apiBase).origin;
    if (rawUrl.startsWith("/")) return `${origin}${rawUrl}`;
    return `${origin}/${rawUrl}`;
  } catch {
    return rawUrl;
  }
}

export function readStoredSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === "string" && parsed.user?.id) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredSession(session) {
  try {
    if (!session) window.localStorage.removeItem(SESSION_KEY);
    else window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function foldRoomEvent(prev, event, payload) {
  if (event === "room:snapshot") {
    return payload ? { ...payload } : null;
  }
  if (!prev) return prev;
  if (event === "playback:state") {
    const curVer = prev.playback?.version ?? -1;
    if (typeof payload?.version === "number" && payload.version < curVer) {
      return prev;
    }
    const next = {
      ...prev,
      playback: payload,
    };
    if (payload && Object.prototype.hasOwnProperty.call(payload, "currentItem")) {
      next.currentItem = payload.currentItem;
    }
    return next;
  }
  if (event === "queue:updated") {
    const curVer = prev.queue?.version ?? -1;
    if (typeof payload?.version === "number" && payload.version < curVer) {
      return prev;
    }
    return {
      ...prev,
      queue: payload,
    };
  }
  if (event === "room:members") {
    const members = Array.isArray(payload) ? payload : payload?.members;
    if (!Array.isArray(members)) return prev;
    return {
      ...prev,
      members,
    };
  }
  return prev;
}
