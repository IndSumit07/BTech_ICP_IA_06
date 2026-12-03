import React, { useEffect, useState } from "react";
import { nameOf, send } from "./shared.jsx";
const emojis = ["🎵", "🔥", "❤️", "👏", "🎉", "💚"];
export function Chat(props) {
  return props.room ? <RoomChat key={props.room.code} {...props} /> : null;
}
function RoomChat({ room, socket, api }) {
  const [messages, setMessages] = useState([]),
    [text, setText] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    function merge(rows) {
      setMessages((old) =>
        Array.from(new Map([...old, ...rows].map((m) => [m.id, m])).values())
          .sort((a, b) => a.at - b.at)
          .slice(-50),
      );
    }
    function incoming(row) {
      merge([row]);
    }
    async function refresh() {
      try {
        const rows = await api(
          "/rooms/" + encodeURIComponent(room.code) + "/messages",
        );
        if (live) merge(rows);
      } catch (err) {
        if (live) setError(err.message);
      } finally {
        if (live) setLoading(false);
      }
    }
    socket.on("chat:message", incoming);
    socket.on("connect", refresh);
    refresh();
    return () => {
      live = false;
      socket.off("chat:message", incoming);
      socket.off("connect", refresh);
    };
  }, [socket, api, room.code]);
  async function post(event, payload) {
    try {
      setError("");
      await send(socket, event, payload);
      if (event === "chat:message")
        setText((old) => (old === payload.text ? "" : old));
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <section className="jam-community">
      <h2>Chat</h2>
      {loading ? (
        <p>Loading messages…</p>
      ) : (
        !messages.length && <p>No messages yet.</p>
      )}
      <ul aria-live="polite">
        {messages.map((m) => (
          <li key={m.id}>
            <strong>{nameOf(room, m.userId)}</strong> {m.text}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          post("chat:message", { text });
        }}
      >
        <label>
          Message{" "}
          <input
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button disabled={!text.trim()}>Send</button>
      </form>
      <div aria-label="Reactions">
        {emojis.map((emoji) => (
          <button
            key={emoji}
            aria-label={"React " + emoji}
            onClick={() => post("reaction", { emoji })}
          >
            {emoji}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function ReactionOverlay({ socket, room }) {
  const [list, setList] = useState([]);
  useEffect(() => {
    if (!socket || !room?.code) return;
    let seq = 0;
    const timers = new Set();
    setList([]);
    function show({ emoji }) {
      const id = ++seq;
      setList((old) => [...old.slice(-15), { id, emoji }]);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setList((old) => old.filter((r) => r.id !== id));
      }, 2000);
      timers.add(timer);
    }
    socket.on("reaction", show);
    return () => {
      socket.off("reaction", show);
      for (const t of timers) clearTimeout(t);
    };
  }, [socket, room?.code]);
  return (
    <div aria-hidden="true" className="jam-reactions">
      {list.map((r) => (
        <span key={r.id} style={{ left: ((r.id * 17) % 85) + "%" }}>
          {r.emoji}
        </span>
      ))}
    </div>
  );
}
