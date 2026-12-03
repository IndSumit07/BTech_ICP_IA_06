import './rooms.css';

export function Members({ room }) {
  const members = Array.isArray(room?.members) ? room.members : [];

  return (
    <section className="rooms-surface rooms-card" aria-label="Room members">
      <h2 className="rooms-title">Members ({members.length})</h2>
      {members.length === 0 ? (
        <p className="rooms-subtitle">No active members in this room yet.</p>
      ) : (
        <ul className="rooms-list">
          {members.map((member) => (
            <li key={member.userId} className="rooms-list-item">
              <span>{member.name}</span>
              <span className="rooms-badge">{member.role}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
