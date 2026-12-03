import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import {
  foldRoomEvent,
  getApiBase,
  getSocketUrl,
  readStoredSession,
  resolveMediaUrl,
  writeStoredSession,
} from "./helpers.js";

const AppContext = createContext(null);

export function AppProvider({
  children,
  initialSession,
  initialRoom = null,
  socketFactory,
  fetchImpl,
}) {
  const routerNavigate = useNavigate();
  const [session, setSession] = useState(() =>
    initialSession !== undefined ? initialSession : readStoredSession(),
  );
  const [room, setRoom] = useState(initialRoom);
  const [socket, setSocket] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [roomError, setRoomError] = useState("");
  const trackCacheRef = useRef(new Map());
  const activeCodeRef = useRef(null);

  const navigate = useCallback(
    (path) => {
      routerNavigate(path);
    },
    [routerNavigate],
  );

  const onSessionChange = useCallback((nextSession) => {
    trackCacheRef.current.clear();
    if (!nextSession) {
      setRoom(null);
      activeCodeRef.current = null;
    }
    writeStoredSession(nextSession);
    setSession(nextSession);
  }, []);

  const api = useCallback(
    async (path, { method = "GET", body, headers = {} } = {}) => {
      const base = getApiBase();
      const normalized = path.startsWith("/") ? path : `/${path}`;
      const url = normalized.startsWith("/api/v1/")
        ? resolveMediaUrl(normalized, base)
        : `${base}${normalized}`;

      const reqHeaders = { ...headers };
      if (session?.token) {
        reqHeaders.Authorization = `Bearer ${session.token}`;
      }

      let payloadBody = body;
      if (body !== undefined && !(body instanceof FormData)) {
        reqHeaders["Content-Type"] = "application/json";
        payloadBody = JSON.stringify(body);
      }

      const doFetch = fetchImpl || window.fetch.bind(window);
      const response = await doFetch(url, {
        method,
        headers: reqHeaders,
        body: payloadBody,
      });

      const contentType = response.headers?.get?.("content-type") || "";
      const parsed = contentType.includes("application/json")
        ? await response.json()
        : await response
            .text()
            .then((text) => {
              try {
                return JSON.parse(text);
              } catch {
                return { success: response.ok, data: text };
              }
            });

      if (!response.ok || parsed?.success === false) {
        // An expired or previous demo token cannot authenticate this session.
        if (response.status === 401 && session?.token) onSessionChange(null);
        const message =
          parsed?.error?.message ||
          parsed?.message ||
          `Request failed (${response.status})`;
        const err = new Error(message);
        err.status = response.status;
        err.code = parsed?.error?.code || "REQUEST_FAILED";
        err.details = parsed?.error?.details;
        throw err;
      }

      return parsed?.data !== undefined ? parsed.data : parsed;
    },
    [session?.token, fetchImpl, onSessionChange],
  );

  // Single authenticated socket per active session
  useEffect(() => {
    if (!session?.token) {
      setSocket(null);
      setSocketConnected(false);
      return undefined;
    }

    const client = socketFactory
      ? socketFactory(getSocketUrl(), {
          auth: { token: session.token },
          transports: ["websocket", "polling"],
        })
      : io(getSocketUrl(), {
          auth: { token: session.token },
          transports: ["websocket", "polling"],
        });

    setSocket(client);
    setSocketConnected(Boolean(client.connected));

    const onConnect = () => {
      setSocketConnected(true);
      if (activeCodeRef.current) {
        client.emit("room:join", { code: activeCodeRef.current }, (ack) => {
          if (ack?.success && ack.data) {
            setRoom(foldRoomEvent(null, "room:snapshot", ack.data));
            setRoomError("");
          }
        });
      }
    };
    const onDisconnect = () => setSocketConnected(false);
    const onSnapshot = (data) => {
      setRoom((prev) => foldRoomEvent(prev, "room:snapshot", data));
      setRoomError("");
    };
    const onPlayback = (data) =>
      setRoom((prev) => foldRoomEvent(prev, "playback:state", data));
    const onQueue = (data) =>
      setRoom((prev) => foldRoomEvent(prev, "queue:updated", data));
    const onMembers = (data) =>
      setRoom((prev) => foldRoomEvent(prev, "room:members", data));

    const removed=({reason})=>{activeCodeRef.current=null;setRoom(null);setRoomError(reason || "You left the room");};
    const ended=()=>onSessionChange(null);
    for(const event of ["room:kicked","room:banned","room:closed"]) client.on(event,removed);
    client.on("auth:revoked",ended);
    client.on("connect", onConnect);
    client.on("disconnect", onDisconnect);
    client.on("room:snapshot", onSnapshot);
    client.on("playback:state", onPlayback);
    client.on("queue:updated", onQueue);
    client.on("room:members", onMembers);

    return () => {
      for(const event of ["room:kicked","room:banned","room:closed"]) client.off(event,removed);
      client.off("auth:revoked",ended);
      client.off("connect", onConnect);
      client.off("disconnect", onDisconnect);
      client.off("room:snapshot", onSnapshot);
      client.off("playback:state", onPlayback);
      client.off("queue:updated", onQueue);
      client.off("room:members", onMembers);
      client.disconnect?.();
      setSocketConnected(false);
    };
  }, [session?.token, socketFactory,onSessionChange]);

  const joinRoom = useCallback(
    async (code) => {
      const normalizedCode = String(code || "").trim().toUpperCase();
      if (!normalizedCode) return;
      activeCodeRef.current = normalizedCode;
      setRoomError("");

      if (socket && socket.connected) {
        socket.emit("room:join", { code: normalizedCode }, (ack) => {
          if (ack?.success && ack.data) {
            setRoom(foldRoomEvent(null, "room:snapshot", ack.data));
          } else if (ack && ack.success === false) {
            setRoomError(ack.error?.message || "Unable to join room");
          }
        });
      } else if (session?.token) {
        try {
          const snapshot = await api(
            `/rooms/${encodeURIComponent(normalizedCode)}`,
          );
          if (activeCodeRef.current === normalizedCode) {
            setRoom((prev) => prev || snapshot);
          }
        } catch (err) {
          if (activeCodeRef.current === normalizedCode) {
            setRoomError(err.message);
          }
        }
      }
    },
    [socket, session?.token, api],
  );

  const leaveRoom = useCallback(() => {
    const previousCode = activeCodeRef.current;
    activeCodeRef.current = null;
    setRoom(null);
    setRoomError("");
    if (previousCode && socket?.connected) {
      socket.emit("room:leave", { code: previousCode }, () => {});
    }
  }, [socket]);

  const media = useMemo(() => {
    return {
      track(id) {
        const code = activeCodeRef.current;
        const key = `${session?.token || "anon"}:${code || ""}:${id}`;
        if (!trackCacheRef.current.has(key)) {
          const req = api(`/tracks/${encodeURIComponent(id)}${code ? "?code="+encodeURIComponent(code) : ""}`).catch((err) => {
            trackCacheRef.current.delete(key);
            throw err;
          });
          trackCacheRef.current.set(key, req);
        }
        return trackCacheRef.current.get(key);
      },
      async url(id, { code, preview = false } = {}) {
        const data = await api(
          `/tracks/${encodeURIComponent(id)}/ticket`,
          {
            method: "POST",
            body: {
              ...(code ? { code } : {}),
              preview: Boolean(preview),
            },
          },
        );
        return resolveMediaUrl(data?.url || "");
      },
      invalidateTrack(id) {
        for (const key of trackCacheRef.current.keys()) {
          if (key.endsWith(`:${id}`)) trackCacheRef.current.delete(key);
        }
      },
    };
  }, [api, session?.token]);

  const value = useMemo(
    () => ({
      session,
      api,
      socket,
      socketConnected,
      room,
      roomError,
      media,
      navigate,
      onSessionChange,
      joinRoom,
      leaveRoom,
    }),
    [
      session,
      api,
      socket,
      socketConnected,
      room,
      roomError,
      media,
      navigate,
      onSessionChange,
      joinRoom,
      leaveRoom,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useAppContext must be used inside AppProvider");
  }
  return ctx;
}
