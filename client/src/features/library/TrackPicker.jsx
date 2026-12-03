import React, { useEffect, useRef, useState } from "react";

function formatDuration(ms) {
  const sec = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function TrackPicker({ session, api, socket, room, media, searchInputRef }) {
  const [search, setSearch] = useState("");
  const [genre, setGenre] = useState("");
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);
  const [data, setData] = useState({ items: [], page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [addingId, setAddingId] = useState(null);
  const [previewId, setPreviewId] = useState(null);
  const [showUpload, setShowUpload] = useState(false);

  // Host private-room upload form state
  const [upTitle, setUpTitle] = useState("");
  const [upArtist, setUpArtist] = useState("");
  const [upGenre, setUpGenre] = useState("Lo-fi");
  const [upLicence, setUpLicence] = useState("OWN");
  const [upFile, setUpFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const audioRef = useRef(null);
  const timerRef = useRef(null);

  const myRole = room?.members?.find((m) => m.userId === session?.user?.id)?.role;
  const isHost = myRole === "HOST";
  const canAdd =
    ["HOST", "DJ"].includes(myRole) || room?.settings?.whoCanAdd === "EVERYONE";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), limit: "6" });
    if (search.trim()) params.set("search", search.trim());
    if (genre) params.set("genre", genre);
    if (room?.code) params.set("roomCode", room.code);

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
  }, [api, search, genre, page, room?.code, refreshTick]);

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

  async function togglePreview(trackId) {
    setError("");
    if (previewId === trackId) {
      stopPreview();
      return;
    }
    stopPreview();
    try {
      const url = await media.url(trackId, { preview: true });
      const audio = new Audio(url);
      audioRef.current = audio;
      setPreviewId(trackId);
      audio.addEventListener("timeupdate", () => {
        if (audio.currentTime >= 10) stopPreview();
      });
      audio.addEventListener("ended", stopPreview);
      timerRef.current = setTimeout(stopPreview, 10200);
      await audio.play();
    } catch (err) {
      setError(err.message || "Preview failed");
      stopPreview();
    }
  }

  async function handleAdd(track) {
    setError("");
    setStatusMsg("");
    if (!socket?.connected) {
      setError("Live sync is disconnected. Reconnect and try again.");
      return;
    }
    setAddingId(track.id);
    try {
      const ack = await socket.timeout(5000).emitWithAck("queue:add", {
        trackId: track.id,
      });
      if (!ack?.success) {
        throw new Error(ack?.error?.message || "Could not add track to queue");
      }
      setStatusMsg(`Added "${track.title}" to queue.`);
    } catch (err) {
      setError(err.message || "Failed to queue track");
    } finally {
      setAddingId(null);
    }
  }

  async function handlePrivateUpload(e) {
    e.preventDefault();
    setError("");
    setStatusMsg("");
    if (!upFile) {
      setError("Choose an audio file to upload.");
      return;
    }
    if (!upTitle.trim() || !upArtist.trim() || !upLicence.trim()) {
      setError("Title, artist, and licence are required.");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("title", upTitle.trim());
      form.append("artist", upArtist.trim());
      form.append("genre", upGenre);
      form.append("licence", upLicence.trim());
      form.append("audio", upFile);
      const created = await api(`/rooms/${encodeURIComponent(room.code)}/tracks`, {
        method: "POST",
        body: form,
      });
      setStatusMsg(`Uploaded private track "${created.title}".`);
      setUpTitle("");
      setUpArtist("");
      setUpFile(null);
      setShowUpload(false);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err.message || "Private upload failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <section aria-label="Add tracks to room queue">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.6rem" }}>
        <h2 style={{ margin: 0 }}>Add tracks</h2>
        {isHost && (
          <button
            type="button"
            onClick={() => setShowUpload((s) => !s)}
          >
            {showUpload ? "Close upload" : "Upload private track"}
          </button>
        )}
      </div>

      {showUpload && isHost && (
        <form className="ps-card" style={{ marginBottom: "0.85rem" }} onSubmit={handlePrivateUpload}>
          <h3 style={{ marginTop: 0 }}>Room-only upload</h3>
          <div className="ps-form-grid">
            <div className="ps-field">
              <label htmlFor="priv-title">Title</label>
              <input id="priv-title" value={upTitle} onChange={(e) => setUpTitle(e.target.value)} required />
            </div>
            <div className="ps-field">
              <label htmlFor="priv-artist">Artist</label>
              <input id="priv-artist" value={upArtist} onChange={(e) => setUpArtist(e.target.value)} required />
            </div>
            <div className="ps-field">
              <label htmlFor="priv-genre">Genre</label>
              <select id="priv-genre" value={upGenre} onChange={(e) => setUpGenre(e.target.value)}>
                <option value="Ambient">Ambient</option>
                <option value="Lo-fi">Lo-fi</option>
                <option value="Electronic">Electronic</option>
                <option value="Downtempo">Downtempo</option>
                <option value="Synthpop">Synthpop</option>
              </select>
            </div>
            <div className="ps-field">
              <label htmlFor="priv-licence">Licence</label>
              <input id="priv-licence" value={upLicence} onChange={(e) => setUpLicence(e.target.value)} required />
            </div>
            <div className="ps-field">
              <label htmlFor="priv-file">Audio file</label>
              <input
                id="priv-file"
                type="file"
                accept=".wav,audio/wav"
                onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                required
              />
            </div>
          </div>
          <div style={{ marginTop: "0.75rem" }}>
            <button type="submit" className="ps-btn-primary" disabled={uploading}>
              {uploading ? "Uploading…" : "Upload to room"}
            </button>
          </div>
        </form>
      )}

      <div className="ps-toolbar">
        <input
          ref={searchInputRef}
          type="search"
          value={search}
          placeholder="Search title, artist, genre, mood…"
          aria-label="Search tracks to add"
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Filter picker by genre"
          value={genre}
          onChange={(e) => {
            setGenre(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All genres</option>
          <option value="Ambient">Ambient</option>
          <option value="Lo-fi">Lo-fi</option>
          <option value="Electronic">Electronic</option>
          <option value="Downtempo">Downtempo</option>
          <option value="Synthpop">Synthpop</option>
        </select>
      </div>

      {!canAdd && (
        <p className="ps-alert" role="status">
          Only the Host or DJs can add tracks in this room.
        </p>
      )}
      {statusMsg && (
        <p className="ps-alert ps-alert--success" role="status">
          {statusMsg}
        </p>
      )}
      {error && (
        <p className="ps-alert ps-alert--error" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status">Loading tracks…</p>
      ) : !data.items?.length ? (
        <p role="status">No matching tracks found.</p>
      ) : (
        <>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {data.items.map((track) => (
              <li
                key={track.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  padding: "0.55rem 0.65rem",
                  borderRadius: "var(--ps-radius-sm)",
                  background: "var(--ps-surface-2)",
                  border: "1px solid var(--ps-border)",
                }}
              >
                <div style={{ minWidth: 0, flex: "1 1 160px" }}>
                  <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {track.title}
                    {track.roomCode && <span className="ps-chip" style={{ marginLeft: "0.4rem" }}>Private</span>}
                  </div>
                  <small style={{ color: "var(--ps-text-muted)" }}>
                    {track.artist} · {track.genre} · {formatDuration(track.durationMs)}
                  </small>
                </div>
                <div style={{ display: "flex", gap: "0.35rem" }}>
                  <button type="button" onClick={() => togglePreview(track.id)}>
                    {previewId === track.id ? "Stop" : "10s"}
                  </button>
                  <button
                    type="button"
                    className="ps-btn-primary"
                    disabled={!canAdd || addingId === track.id}
                    onClick={() => handleAdd(track)}
                  >
                    {addingId === track.id ? "Adding…" : "Add"}
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {data.totalPages > 1 && (
            <div className="ps-pagination">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </button>
              <span className="ps-badge">
                {page} / {data.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
