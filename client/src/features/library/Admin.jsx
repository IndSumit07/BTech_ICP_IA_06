import React, { useEffect, useState } from "react";

export function Admin({ AdminModeration, api, session, ...props }) {
  const [tab, setTab] = useState("upload");
  const [tracks, setTracks] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Upload form
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [genre, setGenre] = useState("Ambient");
  const [moods, setMoods] = useState("");
  const [licence, setLicence] = useState("");
  const [attribution, setAttribution] = useState("");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  async function refreshLibrary() {
    setLoading(true);
    setError("");
    try {
      const [listRes, statsRes] = await Promise.all([
        api("/admin/tracks?limit=50"),
        api("/admin/stats"),
      ]);
      setTracks(listRes?.items || []);
      setStats(statsRes || null);
    } catch (err) {
      setError(err.message || "Failed to load admin library data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (tab === "catalogue" || tab === "stats") {
      refreshLibrary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function handleUpload(e) {
    e.preventDefault();
    setError("");
    setStatusMsg("");
    if (!title.trim() || !artist.trim() || !licence.trim() || !file) {
      setError("Title, artist, licence, and an audio file are required.");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("title", title.trim());
      form.append("artist", artist.trim());
      form.append("genre", genre);
      form.append("moods", moods);
      form.append("licence", licence.trim());
      form.append("attribution", attribution.trim() || artist.trim());
      form.append("audio", file);

      const created = await api("/admin/tracks", {
        method: "POST",
        body: form,
      });
      setStatusMsg(`Published "${created.title}" to the global catalogue.`);
      setTitle("");
      setArtist("");
      setMoods("");
      setLicence("");
      setAttribution("");
      setFile(null);
    } catch (err) {
      setError(err.message || "Global upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function toggleActive(track) {
    setError("");
    try {
      const nextActive = track.active === false;
      await api(`/admin/tracks/${encodeURIComponent(track.id)}`, {
        method: "PATCH",
        body: { active: nextActive },
      });
      await refreshLibrary();
    } catch (err) {
      setError(err.message || "Failed to update track status");
    }
  }

  return (
    <section className="ps-card" aria-label="Admin console">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", marginBottom: "0.75rem" }}>
        <h1 style={{ margin: 0 }}>Admin Console</h1>
        <span className="ps-badge">{session?.user?.name || "Admin"}</span>
      </div>

      <div className="ps-tablist" role="tablist" aria-label="Admin sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "upload"}
          className="ps-tab"
          onClick={() => setTab("upload")}
        >
          Global Upload
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "catalogue"}
          className="ps-tab"
          onClick={() => setTab("catalogue")}
        >
          Catalogue
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "stats"}
          className="ps-tab"
          onClick={() => setTab("stats")}
        >
          Stats
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "moderation"}
          className="ps-tab"
          onClick={() => setTab("moderation")}
        >
          Rooms & Users
        </button>
      </div>

      {statusMsg && (
        <div className="ps-alert ps-alert--success" role="status">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="ps-alert ps-alert--error" role="alert">
          {error}
        </div>
      )}

      {tab === "upload" && (
        <form onSubmit={handleUpload}>
          <div className="ps-form-grid">
            <div className="ps-field">
              <label htmlFor="adm-title">Track title</label>
              <input id="adm-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="ps-field">
              <label htmlFor="adm-artist">Artist</label>
              <input id="adm-artist" value={artist} onChange={(e) => setArtist(e.target.value)} required />
            </div>
            <div className="ps-field">
              <label htmlFor="adm-genre">Genre</label>
              <select id="adm-genre" value={genre} onChange={(e) => setGenre(e.target.value)}>
                <option value="Ambient">Ambient</option>
                <option value="Lo-fi">Lo-fi</option>
                <option value="Electronic">Electronic</option>
                <option value="Downtempo">Downtempo</option>
                <option value="Synthpop">Synthpop</option>
              </select>
            </div>
            <div className="ps-field">
              <label htmlFor="adm-moods">Moods (comma separated)</label>
              <input id="adm-moods" value={moods} placeholder="calm, focus" onChange={(e) => setMoods(e.target.value)} />
            </div>
            <div className="ps-field">
              <label htmlFor="adm-licence">Verified licence</label>
              <input id="adm-licence" value={licence} placeholder="CC0-1.0 or CC BY 4.0" onChange={(e) => setLicence(e.target.value)} required />
            </div>
            <div className="ps-field">
              <label htmlFor="adm-attr">Attribution</label>
              <input id="adm-attr" value={attribution} placeholder="Credit line" onChange={(e) => setAttribution(e.target.value)} />
            </div>
            <div className="ps-field">
              <label htmlFor="adm-file">Audio file (WAV/MP3/OGG/MP4/FLAC)</label>
              <input
                id="adm-file"
                type="file"
                accept="audio/*"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                required
              />
            </div>
          </div>
          <div style={{ marginTop: "0.85rem" }}>
            <button type="submit" className="ps-btn-primary" disabled={uploading}>
              {uploading ? "Uploading…" : "Publish global track"}
            </button>
          </div>
        </form>
      )}

      {tab === "catalogue" && (
        <div>
          {loading ? (
            <p role="status">Loading catalogue…</p>
          ) : !tracks.length ? (
            <p role="status">No tracks in catalogue.</p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {tracks.map((t) => (
                <li
                  key={t.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.5rem",
                    flexWrap: "wrap",
                    padding: "0.6rem",
                    background: "var(--ps-surface-2)",
                    borderRadius: "var(--ps-radius-sm)",
                    border: "1px solid var(--ps-border)",
                  }}
                >
                  <div>
                    <strong>{t.title}</strong> · {t.artist} ({t.genre})
                    <small style={{ display: "block", color: "var(--ps-text-muted)" }}>
                      Licence: {t.licence} {t.roomCode ? `· Private (${t.roomCode})` : "· Global"}
                    </small>
                  </div>
                  <button type="button" onClick={() => toggleActive(t)}>
                    {t.active === false ? "Activate" : "Deactivate"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "stats" && (
        <div>
          {loading ? (
            <p role="status">Loading stats…</p>
          ) : stats ? (
            <div className="ps-chip-row">
              <span className="ps-badge">Total tracks: {stats.totalTracks}</span>
              <span className="ps-badge ps-badge--live">Active: {stats.activeTracks}</span>
              <span className="ps-badge">Private room tracks: {stats.privateTracks}</span>
              {Object.entries(stats.genres || {}).map(([g, count]) => (
                <span key={g} className="ps-badge">
                  {g}: {count}
                </span>
              ))}
            </div>
          ) : (
            <p>No stats available.</p>
          )}
        </div>
      )}

      {tab === "moderation" &&
        (AdminModeration ? (
          <AdminModeration api={api} session={session} {...props} />
        ) : (
          <p className="ps-alert">
            Room & user moderation controls are provided by M1 (<code>AdminModeration</code>).
          </p>
        ))}
    </section>
  );
}
