import React, { useEffect, useState } from "react";

export function useLoad(fetchValue, deps) {
  const [state, set] = useState({ loading: true });
  useEffect(() => {
    let live = true;
    set({ loading: true });
    Promise.resolve()
      .then(fetchValue)
      .then(
        (data) => live && set({ data }),
        (err) => live && set({ error: err.message }),
      );
    return () => {
      live = false;
    };
  }, deps);
  return state;
}
export function Track({ id, media }) {
  const { data } = useLoad(() => media.track(id), [media, id]);
  return (
    <span>
      {data ? [data.title, data.artist].filter(Boolean).join(" · ") : id}
    </span>
  );
}
export function nameOf(room, id) {
  return room?.members?.find((m) => m.userId === id)?.name || id;
}
export async function send(socket, event, payload) {
  if (!socket?.connected) throw Error("Reconnect to the room and try again.");
  const result = await socket.timeout(5000).emitWithAck(event, payload);
  if (!result?.success) throw Error(result?.error?.message || "Request failed");
  return result.data;
}
