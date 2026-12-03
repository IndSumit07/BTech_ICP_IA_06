import React, { useState } from "react";
import { Track, nameOf, useLoad } from "./shared.jsx";
export function Profile({ api, session, media }) {
  const { loading, error, data } = useLoad(
    () => api("/users/me/stats"),
    [api, session?.user?.id],
  );
  const topTracks = data?.topTracks ?? [];
  return (
    <section className="jam-community">
      <h2>Listening stats</h2>
      {loading ? (
        "Loading stats…"
      ) : error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <p>
            {data.roomsJoined} rooms joined · {data.minutesListened} minutes
            listened
          </p>
          <h3>Top tracks</h3>
          {!topTracks.length && (
            <p>Your listening history starts with your first track.</p>
          )}
          <ol>
            {topTracks.map((t) => (
              <li key={t.trackId}>
                <Track id={t.trackId} media={media} /> ·{" "}
                {Math.round(t.ms / 1000)} s
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
export function RoomHistory(props) {
  return props.room ? <History key={props.room.code} {...props} /> : null;
}
function History({ api, room, media }) {
  const [page, setPage] = useState(1);
  const { data, error, loading } = useLoad(
    () =>
      api("/rooms/" + encodeURIComponent(room.code) + "/history?page=" + page),
    [api, room.code, room.currentItem?.id, page],
  );
  const items = data?.items ?? [];
  return (
    <section className="jam-community">
      <h2>Room history</h2>
      {loading ? (
        "Loading history…"
      ) : error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          {!items.length && <p>No tracks played yet.</p>}
          <ol>
            {items.map((row) => (
              <li key={row.itemId}>
                <Track id={row.trackId} media={media} /> · added by{" "}
                {nameOf(room, row.addedBy)}
                {row.skipped ? " · skipped" : ""}
              </li>
            ))}
          </ol>
          {data.totalPages > 1 && (
            <>
              <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button
                disabled={page >= data.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
