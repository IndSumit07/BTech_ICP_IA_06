import { useCallback, useEffect, useState } from 'react';
import './rooms.css';

export function AdminModeration({ session, api }) {
  const [rooms, setRooms] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isAdmin = session?.user?.role === 'ADMIN';

  const loadData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const [roomsRes, usersRes] = await Promise.all([
        api('/admin/rooms?limit=25'),
        api('/admin/users?limit=25'),
      ]);
      setRooms(Array.isArray(roomsRes?.items) ? roomsRes.items : []);
      setUsers(Array.isArray(usersRes?.items) ? usersRes.items : []);
    } catch (err) {
      setError(err?.message || 'Unable to load moderation data');
    } finally {
      setLoading(false);
    }
  }, [api, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!isAdmin) {
    return null;
  }

  async function handleCloseRoom(code) {
    setError('');
    try {
      await api(`/admin/rooms/${code}/close`, { method: 'POST' });
      await loadData();
    } catch (err) {
      setError(err?.message || 'Unable to close room');
    }
  }

  async function handleToggleBan(user) {
    setError('');
    try {
      await api(`/admin/users/${user.id}/ban`, {
        method: 'PATCH',
        body: { isBanned: !user.isBanned },
      });
      await loadData();
    } catch (err) {
      setError(err?.message || 'Unable to update user status');
    }
  }

  return (
    <section className="rooms-surface rooms-card" aria-label="Room and user moderation">
      <div className="rooms-header">
        <h2 className="rooms-title">Room & User Moderation</h2>
        <button type="button" className="rooms-btn" onClick={loadData} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error ? (
        <div className="rooms-alert" role="alert" style={{ marginTop: '0.75rem' }}>
          {error}
        </div>
      ) : null}

      <div className="rooms-grid" style={{ marginTop: '1rem' }}>
        <div>
          <h3 className="rooms-title" style={{ fontSize: '1.05rem' }}>
            Rooms ({rooms.length})
          </h3>
          <ul className="rooms-list">
            {rooms.map((item) => (
              <li key={item.code} className="rooms-list-item">
                <div>
                  <strong>{item.name}</strong>
                  <p className="rooms-subtitle">
                    {item.code} · {item.status} · {item.activeCount} active
                  </p>
                </div>
                {item.status !== 'CLOSED' ? (
                  <button
                    type="button"
                    className="rooms-btn"
                    onClick={() => handleCloseRoom(item.code)}
                  >
                    Close room
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="rooms-title" style={{ fontSize: '1.05rem' }}>
            Users ({users.length})
          </h3>
          <ul className="rooms-list">
            {users.map((u) => (
              <li key={u.id} className="rooms-list-item">
                <div>
                  <strong>{u.name}</strong> <span className="rooms-badge">{u.role}</span>
                  <p className="rooms-subtitle">{u.email}</p>
                </div>
                {u.id !== session?.user?.id ? (
                  <button
                    type="button"
                    className="rooms-btn"
                    onClick={() => handleToggleBan(u)}
                  >
                    {u.isBanned ? 'Reinstate' : 'Suspend'}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
