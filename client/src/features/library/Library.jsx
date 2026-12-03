import React, { useEffect, useRef, useState } from "react";
import { resolveMediaUrl } from "../../app/helpers.js";

const GENRES = ["Ambient", "Lo-fi", "Electronic", "Downtempo", "Synthpop"];
const MOODS = [
  "calm",
  "chill",
  "energetic",
  "focus",
  "warm",
  "night",
  "upbeat",
  "retro",
  "bright",
];

function formatDuration(ms) {
  const sec = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function Library({ session, api, media }) {
  const [search, setSearch] = useState("");
  const [genre, setGenre] = useState("");
  const [mood, setMood] = useState("");
  const [sort, setSort] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState({ items: [], page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [previewId, setPreviewId] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const audioRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", "12");
    if (search.trim()) params.set("search", search.trim());
    if (genre) params.set("genre", genre);
    if (mood) params.set("mood", mood);
    if (sort) params.set("sort", sort);

    api(`/tracks?${params.toString()}`)
      .then((res) => {
        if (active) setData(res || { items: [], page: 1, total: 0, totalPages: 1 });
      })
      .catch((err) => {
        if (active) setError(err.message || "Failed to load tracks");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [api, search, genre, mood, sort, page]);

  function stopPreview() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    setPreviewId(null);
  }

  useEffect(() => () => stopPreview(), []);

  async function togglePreview(track) {
    setPreviewError("");
    if (previewId === track.id) {
      stopPreview();
      return;
    }
    stopPreview();

    if (!session?.token) {
      setPreviewError("Sign in to play licensed 10-second previews.");
      return;
    }

    try {
      const url = await media.url(track.id, { preview: true });
      const audio = new Audio(url);
      audio.preload = "auto";
      audioRef.current = audio;
      setPreviewId(track.id);

      audio.addEventListener("timeupdate", () => {
        if (audio.currentTime >= 10) {
          stopPreview();
        }
      });
      audio.addEventListener("ended", stopPreview);
      audio.addEventListener("error", () => {
        setPreviewError("Preview audio could not be loaded.");
        stopPreview();
      });

      timerRef.current = setTimeout(stopPreview, 10200);
      await audio.play();
    } catch (err) {
      setPreviewError(err.message || "Unable to start 10s preview.");
      stopPreview();
    }
  }

  return (
    <section className="ps-card" aria-label="Licensed music catalogue">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", marginBottom: "0.75rem" }}>
        <div>
          <h1 style={{ margin: 0 }}>Licensed Music Library</h1>
          <p style={{ margin: "0.2rem 0 0", color: "var(--ps-text-muted)" }}>
            Verified tracks with stored licences, attribution, and 10-second previews.
          </p>
        </div>
        <span className="ps-badge">{data.total || 0} tracks</span>
      </div>

      <div className="ps-toolbar">
        <label className="ps-sr-only" htmlFor="lib-search">
          Search tracks
        </label>
        <input
          id="lib-search"
          type="search"
          value={search}
          placeholder="Search title, artist, genre or mood…"
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />

        <label className="ps-sr-only" htmlFor="lib-genre">
          Filter by genre
        </label>
        <select
          id="lib-genre"
          value={genre}
          onChange={(e) => {
            setGenre(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All genres</option>
          {GENRES.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>

        <label className="ps-sr-only" htmlFor="lib-mood">
          Filter by mood
        </label>
        <select
          id="lib-mood"
          value={mood}
          onChange={(e) => {
            setMood(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All moods</option>
          {MOODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <label className="ps-sr-only" htmlFor="lib-sort">
          Sort tracks
        </label>
        <select
          id="lib-sort"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Default order</option>
          <option value="title">Title A–Z</option>
          <option value="artist">Artist A–Z</option>
          <option value="duration">Shortest first</option>
          <option value="newest">Newest first</option>
        </select>
      </div>

      {previewError && (
        <div className="ps-alert ps-alert--error" role="alert">
          {previewError}
        </div>
      )}

      {error && (
        <div className="ps-alert ps-alert--error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <p role="status">Loading licensed catalogue…</p>
      ) : !data.items?.length ? (
        <div className="ps-alert" role="status">
          No tracks match your filters. Try clearing the search or genre filter.
        </div>
      ) : (
        <>
          <div className="ps-track-grid">
            {data.items.map((track) => {
              const isPreviewing = previewId === track.id;
              return (
                <article key={track.id} className="ps-track-card">
                  <div className="ps-track-head">
                    <img
                      className="ps-cover"
                      src={resolveMediaUrl(track.coverUrl)}
                      alt={`${track.title} cover`}
                    />
                    <div className="ps-track-meta">
                      <h2 className="ps-track-title">{track.title}</h2>
                      <p className="ps-track-artist">
                        {track.artist} · {formatDuration(track.durationMs)}
                      </p>
                    </div>
                  </div>

                  <div className="ps-chip-row">
                    <span className="ps-chip">{track.genre}</span>
                    {(track.moods || []).map((m) => (
                      <span key={m} className="ps-chip">
                        {m}
                      </span>
                    ))}
                  </div>

                  <small style={{ color: "var(--ps-text-muted)" }}>
                    Licence: {track.licence}
                  </small>
                  <small style={{ color: "var(--ps-text-muted)" }}>
                    {track.attribution}
                  </small>

                  <div style={{ marginTop: "auto", display: "flex", gap: "0.5rem" }}>
                    <button
                      type="button"
                      className={isPreviewing ? "ps-btn-primary" : ""}
                      aria-pressed={isPreviewing}
                      onClick={() => togglePreview(track)}
                    >
                      {isPreviewing ? "Stop preview" : "Preview 10s"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="ps-pagination">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <span className="ps-badge">
              Page {data.page || page} of {data.totalPages || 1}
            </span>
            <button
              type="button"
              disabled={page >= (data.totalPages || 1)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
