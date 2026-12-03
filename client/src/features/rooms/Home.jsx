import { useEffect, useId, useState } from 'react';
import './rooms.css';

export function Home({ session, api, navigate, onSessionChange }) {
  const [joinCode, setJoinCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [search, setSearch] = useState('');
  const [publicRooms, setPublicRooms] = useState([]);
  const [recentRooms, setRecentRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState('');
  const [actionError, setActionError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const joinInputId = useId();
  const roomNameId = useId();
  const coverUrlId = useId();
  const searchId = useId();

  useEffect(() => {
    let cancelled = false;
    async function fetchRooms() {
      if (!session?.token) {
        setPublicRooms([]);
        setRecentRooms([]);
        return;
      }
      setLoadingRooms(true);
      setRoomsError('');
      try {
        const qs = search.trim()
          ? `?search=${encodeURIComponent(search.trim())}&limit=12`
          : '?limit=12';
        const [pubData, recData] = await Promise.all([
          api(`/rooms/public${qs}`),
          api('/rooms/recent').catch(() => ({ items: [] })),
        ]);
        if (!cancelled) {
          setPublicRooms(Array.isArray(pubData?.items) ? pubData.items : []);
          setRecentRooms(Array.isArray(recData?.items) ? recData.items : []);
        }
      } catch (err) {
        if (!cancelled) {
          setRoomsError(err?.message || 'Unable to load rooms');
        }
      } finally {
        if (!cancelled) {
          setLoadingRooms(false);
        }
      }
    }
    fetchRooms();
    return () => {
      cancelled = true;
    };
  }, [api, session?.token, search]);

  async function handleSignOut() {
    setActionError('');
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    } finally {
      onSessionChange(null);
    }
  }

  function handleJoinSubmit(event) {
    event.preventDefault();
    setActionError('');
    const raw = joinCode.trim();
    const match = /\/room\/([A-Za-z0-9_-]+)/i.exec(raw);
    const cleanCode = (match ? match[1] : raw).toUpperCase();
    if (!cleanCode) {
      setActionError('Enter a room invite code or link');
      return;
    }
    navigate(`/room/${cleanCode}`);
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    setActionError('');
    const cleanName = roomName.trim();
    if (cleanName.length < 2) {
      setActionError('Room name must be at least 2 characters');
      return;
    }
    setSubmitting(true);
    try {
      const data = await api('/rooms', {
        method: 'POST',
        body: {
          name: cleanName,
          coverUrl: coverUrl.trim(),
          isPublic,
        },
      });
      if (data?.code) {
        navigate(`/room/${data.code}`);
      }
    } catch (err) {
      setActionError(err?.message || 'Could not create room');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rooms-surface rooms-home-wrap">
      <header className="rooms-card rooms-header">
        <div>
          <h1 className="rooms-title">Listening Rooms</h1>
          <p className="rooms-subtitle">
            {session?.user
              ? `Signed in as ${session.user.name} (${session.user.role})`
              : 'Sign in to create or join a synchronized room.'}
          </p>
        </div>
        <div>
          {session?.user ? (
            <button type="button" className="rooms-btn" onClick={handleSignOut}>
              Sign out
            </button>
          ) : (
            <button
              type="button"
              className="rooms-btn rooms-btn-primary"
              onClick={() => navigate('/auth')}
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      {actionError ? (
        <div className="rooms-alert" role="alert">
          {actionError}
        </div>
      ) : null}

      {session?.user ? (
        <>
          <div className="rooms-grid">
            <section className="rooms-card" aria-label="Create a room">
              <h2 className="rooms-title">Create a room</h2>
              <form className="rooms-form" onSubmit={handleCreateSubmit} style={{ marginTop: '0.75rem' }}>
                <div className="rooms-field">
                  <label className="rooms-label" htmlFor={roomNameId}>
                    Room name
                  </label>
                  <input
                    id={roomNameId}
                    type="text"
                    className="rooms-input"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="Late Night Lo-Fi"
                  />
                </div>
                <div className="rooms-field">
                  <label className="rooms-label" htmlFor={coverUrlId}>
                    Cover image URL (optional)
                  </label>
                  <input
                    id={coverUrlId}
                    type="url"
                    className="rooms-input"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder="https://example.com/cover.jpg"
                  />
                </div>
                <label className="rooms-label" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(e) => setIsPublic(e.target.checked)}
                  />
                  List in public rooms
                </label>
                <button
                  type="submit"
                  className="rooms-btn rooms-btn-primary"
                  disabled={submitting}
                >
                  {submitting ? 'Creating...' : 'Create room'}
                </button>
              </form>
            </section>

            <section className="rooms-card" aria-label="Join with invite code">
              <h2 className="rooms-title">Join by code or link</h2>
              <form className="rooms-form" onSubmit={handleJoinSubmit} style={{ marginTop: '0.75rem' }}>
                <div className="rooms-field">
                  <label className="rooms-label" htmlFor={joinInputId}>
                    Invite code or URL
                  </label>
                  <input
                    id={joinInputId}
                    type="text"
                    className="rooms-input"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    placeholder="LOUNGE or /room/LOUNGE"
                  />
                </div>
                <button type="submit" className="rooms-btn">
                  Join room
                </button>
              </form>
            </section>
          </div>

          {recentRooms.length > 0 ? (
            <section className="rooms-card" aria-label="Recent rooms">
              <h2 className="rooms-title">Recent rooms</h2>
              <ul className="rooms-list">
                {recentRooms.map((item) => (
                  <li key={item.code} className="rooms-list-item">
                    <div>
                      <strong>{item.name}</strong>
                      <p className="rooms-subtitle">
                        Code {item.code} · {item.activeCount ?? 0} listening
                      </p>
                    </div>
                    <button
                      type="button"
                      className="rooms-btn"
                      onClick={() => navigate(`/room/${item.code}`)}
                    >
                      Rejoin
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rooms-card" aria-label="Public rooms">
            <div className="rooms-header">
              <h2 className="rooms-title">Public rooms</h2>
              <div className="rooms-field" style={{ minWidth: '210px' }}>
                <label className="rooms-label" htmlFor={searchId}>
                  Search rooms
                </label>
                <input
                  id={searchId}
                  type="search"
                  className="rooms-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or code"
                />
              </div>
            </div>
            {loadingRooms ? (
              <p className="rooms-subtitle">Loading rooms...</p>
            ) : roomsError ? (
              <div className="rooms-alert" role="alert" style={{ marginTop: '0.75rem' }}>
                {roomsError}
              </div>
            ) : publicRooms.length === 0 ? (
              <p className="rooms-subtitle">No active public rooms match your search.</p>
            ) : (
              <ul className="rooms-list">
                {publicRooms.map((item) => (
                  <li key={item.code} className="rooms-list-item">
                    <div>
                      <strong>{item.name}</strong>
                      <p className="rooms-subtitle">
                        Code {item.code} · {item.activeCount ?? 0} listening
                        {item.currentTrack?.trackId ? ` · Track ${item.currentTrack.trackId}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="rooms-btn rooms-btn-primary"
                      onClick={() => navigate(`/room/${item.code}`)}
                    >
                      Enter
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
