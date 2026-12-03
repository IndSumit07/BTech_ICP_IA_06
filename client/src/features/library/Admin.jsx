import React from "react";

export function Admin({ AdminModeration, ...props }) {
  return (
    <section className="ps-card">
      <h1>Admin Console</h1>
      {AdminModeration ? (
        <AdminModeration {...props} />
      ) : (
        <p className="ps-alert">
          Room & user moderation controls are provided by M1.
        </p>
      )}
    </section>
  );
}
