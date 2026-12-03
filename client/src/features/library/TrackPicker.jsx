import React from "react";

export function TrackPicker({ searchInputRef }) {
  return (
    <section aria-label="Track picker">
      <h2>Add tracks</h2>
      <input
        ref={searchInputRef}
        type="search"
        placeholder="Search licensed tracks..."
        aria-label="Search licensed tracks"
      />
    </section>
  );
}
