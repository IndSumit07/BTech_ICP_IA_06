import { useEffect, useId, useState } from 'react';
import './rooms.css';

export function Home({ session, api, navigate, onSessionChange }) {
  const [joinCode, setJoinCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [publicRooms, setPublicRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState('');
  const [actionError, setActionError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const joinInputId = useId();
  const roomNameId = useId();

  useEffect(() => {
    let cancelled = false;
    async function fetchPublicRooms() {
      if (!session?.token) {
        setPublicRooms([]);
        return;
      }
      setLoadingRooms(true);
      setRoomsError('');
      try {
        const data = await api('/rooms/public');
        if (!cancelled) {
          setPublicRooms(Array.isArray(data?.items) ? data.items : []);
        }
      } catch (err) {
        if (!cancelled) {
          // Room discovery routes land in Milestone 2; treat 404 gracefully in Milestone 1 shell
          if (err?.status === 404 || err?.code === 'NOT_FOUND') {
            setPublicRooms([]);
          } else {
            setRoomsError(err?.message || 'Unable to load public rooms');
          }
        }
      } finally {
        if (!cancelled) {
          setLoadingRooms(false);
        }
      }
    }
    fetchPublicRooms();
    return () => {
      cancelled = true;
    };
  }, [api, session?.token]);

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
    const cleanCode = joinCode.trim().toUpperCase();
    if (!cleanCode) {
      setActionError('Enter a room invite code');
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
        body: { name: cleanName, isPublic },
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
              <h2 className="rooms-title">Join by code</h2>
              <form className="rooms-form" onSubmit={handleJoinSubmit} style={{ marginTop: '0.75rem' }}>
                <div className="rooms-field">
                  <label className="rooms-label" htmlFor={joinInputId}>
                    Invite code
                  </label>
                  <input
                    id={joinInputId}
                    type="text"
                    className="rooms-input"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="ABC123"
                  />
                </div>
                <button type="submit" className="rooms-btn">
                  Join room
                </button>
              </form>
            </section>
          </div>

          <section className="rooms-card" aria-label="Public rooms">
            <h2 className="rooms-title">Public rooms</h2>
            {loadingRooms ? (
              <p className="rooms-subtitle">Loading rooms...</p>
            ) : roomsError ? (
              <div className="rooms-alert" role="alert" style={{ marginTop: '0.75rem' }}>
                {roomsError}
              </div>
            ) : publicRooms.length === 0 ? (
              <p className="rooms-subtitle">No active public rooms yet. Create one to start listening.</p>
            ) : (
              <ul className="rooms-list">
                {publicRooms.map((item) => (
                  <li key={item.code} className="rooms-list-item">
                    <div>
                      <strong>{item.name}</strong>
                      <p className="rooms-subtitle">
                        Code {item.code} · {item.activeCount ?? 0} listening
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
