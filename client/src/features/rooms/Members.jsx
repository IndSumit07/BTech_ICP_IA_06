import { useState } from 'react';
import './rooms.css';

export function Members({ session, api, room }) {
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [copied, setCopied] = useState(false);

  const members = Array.isArray(room?.members) ? room.members : [];
  const currentUserId = session?.user?.id ? String(session.user.id) : '';
  const me = members.find((m) => String(m.userId) === currentUserId);
  const isHost = me?.role === 'HOST';
  const isDjOrHost = me?.role === 'HOST' || me?.role === 'DJ';

  async function runAction(key, fn) {
    setError('');
    setBusyId(key);
    try {
      await fn();
    } catch (err) {
      setError(err?.message || 'Action failed');
    } finally {
      setBusyId('');
    }
  }

  async function handleCopyInvite() {
    if (!room?.code) return;
    const text = room.inviteUrl || `${window.location.origin}/room/${room.code}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Copy failed. Share code: ' + room.code);
    }
  }

  return (
    <section className="rooms-surface rooms-card" aria-label="Room members and controls">
      <div className="rooms-header">
        <div>
          <h2 className="rooms-title">Members ({members.length})</h2>
          {room?.code ? (
            <p className="rooms-subtitle">Invite code: {room.code}</p>
          ) : null}
        </div>
        {room?.code ? (
          <button type="button" className="rooms-btn" onClick={handleCopyInvite}>
            {copied ? 'Copied invite' : 'Copy invite'}
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="rooms-alert" role="alert" style={{ marginTop: '0.75rem' }}>
          {error}
        </div>
      ) : null}

      {isHost && room?.code ? (
        <div className="rooms-list-item" style={{ marginTop: '0.75rem' }}>
          <div>
            <strong>Queue permission</strong>
            <p className="rooms-subtitle">
              Currently: {room.settings?.whoCanAdd === 'DJ_ONLY' ? 'DJs only' : 'Everyone'}
            </p>
          </div>
          <button
            type="button"
            className="rooms-btn"
            disabled={busyId === 'settings'}
            onClick={() =>
              runAction('settings', () =>
                api(`/rooms/${room.code}/settings`, {
                  method: 'PATCH',
                  body: {
                    whoCanAdd:
                      room.settings?.whoCanAdd === 'DJ_ONLY' ? 'EVERYONE' : 'DJ_ONLY',
                  },
                })
              )
            }
          >
            Toggle DJ-only add
          </button>
        </div>
      ) : null}

      {members.length === 0 ? (
        <p className="rooms-subtitle">No active members in this room yet.</p>
      ) : (
        <ul className="rooms-list">
          {members.map((member) => {
            const targetId = String(member.userId);
            const isSelf = targetId === currentUserId;
            const targetIsHost = member.role === 'HOST';

            return (
              <li key={targetId} className="rooms-list-item">
                <div>
                  <strong>{member.name}</strong>{' '}
                  <span className="rooms-badge">{member.role}</span>{' '}
                  {member.muted ? <span className="rooms-badge">MUTED</span> : null}
                </div>

                {!isSelf && !targetIsHost && room?.code ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                    {isHost ? (
                      <button
                        type="button"
                        className="rooms-btn"
                        disabled={busyId === `role-${targetId}`}
                        onClick={() =>
                          runAction(`role-${targetId}`, () =>
                            api(`/rooms/${room.code}/members/${targetId}/role`, {
                              method: 'PATCH',
                              body: { role: member.role === 'DJ' ? 'LISTENER' : 'DJ' },
                            })
                          )
                        }
                      >
                        {member.role === 'DJ' ? 'Revoke DJ' : 'Make DJ'}
                      </button>
                    ) : null}

                    {isDjOrHost ? (
                      <>
                        <button
                          type="button"
                          className="rooms-btn"
                          disabled={busyId === `mute-${targetId}`}
                          onClick={() =>
                            runAction(`mute-${targetId}`, () =>
                              api(`/rooms/${room.code}/members/${targetId}/mute`, {
                                method: 'PATCH',
                                body: { muted: !member.muted },
                              })
                            )
                          }
                        >
                          {member.muted ? 'Unmute' : 'Mute'}
                        </button>
                        <button
                          type="button"
                          className="rooms-btn"
                          disabled={busyId === `kick-${targetId}`}
                          onClick={() =>
                            runAction(`kick-${targetId}`, () =>
                              api(`/rooms/${room.code}/members/${targetId}/kick`, {
                                method: 'POST',
                              })
                            )
                          }
                        >
                          Kick
                        </button>
                      </>
                    ) : null}

                    {isHost ? (
                      <>
                        <button
                          type="button"
                          className="rooms-btn"
                          disabled={busyId === `ban-${targetId}`}
                          onClick={() =>
                            runAction(`ban-${targetId}`, () =>
                              api(`/rooms/${room.code}/members/${targetId}/ban`, {
                                method: 'POST',
                              })
                            )
                          }
                        >
                          Ban
                        </button>
                        <button
                          type="button"
                          className="rooms-btn"
                          disabled={busyId === `transfer-${targetId}`}
                          onClick={() =>
                            runAction(`transfer-${targetId}`, () =>
                              api(`/rooms/${room.code}/transfer`, {
                                method: 'POST',
                                body: { userId: targetId },
                              })
                            )
                          }
                        >
                          Transfer Host
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
