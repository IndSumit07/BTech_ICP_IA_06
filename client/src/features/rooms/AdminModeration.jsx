import './rooms.css';

export function AdminModeration({ session }) {
  if (session?.user?.role !== 'ADMIN') {
    return null;
  }

  return (
    <section className="rooms-surface rooms-card" aria-label="Room and user moderation">
      <h2 className="rooms-title">Room & User Moderation</h2>
      <p className="rooms-subtitle">
        Moderation controls for active rooms and user accounts land in Milestone 3.
      </p>
    </section>
  );
}
