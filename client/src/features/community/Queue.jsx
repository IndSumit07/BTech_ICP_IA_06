import React, { useEffect, useRef, useState } from "react";
import { Track, nameOf, send } from "./shared.jsx";

export function Queue(props) {
  return props.room ? <RoomQueue key={props.room.code} {...props} /> : null;
}
function RoomQueue({ room, session, socket, media }) {
  const { items, version } = room.queue;
  const uid = session?.user?.id;
  const dj = ["HOST", "DJ"].includes(
    room.members.find((m) => m.userId === uid)?.role,
  );
  const [pending, setPending] = useState(null),
    [error, setError] = useState(""),
    [progress, setProgress] = useState(null);
  const dragged = useRef(null);
  useEffect(() => {
    socket.on("skip:progress", setProgress);
    return () => socket.off("skip:progress", setProgress);
  }, [socket]);
  useEffect(() => {
    if (pending?.version <= version) setPending(null);
  }, [pending, version]);
  async function act(event, data) {
    setError("");
    try {
      return await send(socket, event, data);
    } catch (err) {
      setError(err.message);
      return null;
    }
  }
  async function vote(item) {
    const selected = !item.votes.includes(uid);
    setPending({ id: item.id, selected, version: Infinity });
    const updated = await act("queue:vote", { itemId: item.id });
    setPending(
      updated ? { id: item.id, selected, version: updated.version } : null,
    );
  }
  function reorder(from, to) {
    const ids = items.map((i) => i.id),
      index = ids.indexOf(from);
    if (index < 0 || to < 0 || to >= ids.length || index === to) return;
    ids.splice(index, 1);
    ids.splice(to, 0, from);
    act("queue:reorder", { itemIds: ids, baseVersion: version });
  }
  return (
    <section className="jam-community">
      <h2>Queue</h2>
      {!items.length && <p>Add a song to start the queue.</p>}
      <ol>
        {items.map((item, i) => {
          const voted = item.votes.includes(uid);
          const selected =
            pending?.id === item.id && version < pending.version
              ? pending.selected
              : voted;
          return (
            <li
              key={item.id}
              draggable={dj}
              onDragStart={() => {
                dragged.current = item.id;
              }}
              onDragOver={(e) => dj && e.preventDefault()}
              onDrop={() => dj && reorder(dragged.current, i)}
            >
              <Track id={item.trackId} media={media} />{" "}
              <small>Added by {nameOf(room, item.addedBy)}</small>
              <div>
                <button
                  aria-pressed={selected}
                  disabled={!!pending}
                  onClick={() => vote(item)}
                >
                  Vote · {item.votes.length + Number(selected) - Number(voted)}
                </button>
                {(dj || uid === item.addedBy) && (
                  <button
                    onClick={() => act("queue:remove", { itemId: item.id })}
                  >
                    Remove
                  </button>
                )}
                {dj && (
                  <>
                    <button
                      disabled={!i}
                      onClick={() => reorder(item.id, i - 1)}
                    >
                      Move up
                    </button>
                    <button
                      disabled={i === items.length - 1}
                      onClick={() => reorder(item.id, i + 1)}
                    >
                      Move down
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {room.currentItem && (
        <button
          onClick={() =>
            act("skip:vote", { currentItemId: room.currentItem.id })
          }
        >
          Vote to skip{" "}
          {progress?.currentItemId === room.currentItem.id &&
            "(" + progress.votes + "/" + progress.needed + ")"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
