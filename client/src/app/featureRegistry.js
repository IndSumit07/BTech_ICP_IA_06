// Composition-layer feature registry.
// Loads each feature's index.js without hard-failing when teammate modules
// are still landing on main, and immediately resolves them once present.
const discovered = import.meta.glob("../features/*/index.js", { eager: true });

export function loadFeatures(overrides = {}) {
  const rooms = overrides.rooms ?? discovered["../features/rooms/index.js"] ?? {};
  const playback =
    overrides.playback ?? discovered["../features/playback/index.js"] ?? {};
  const community =
    overrides.community ?? discovered["../features/community/index.js"] ?? {};
  const library =
    overrides.library ?? discovered["../features/library/index.js"] ?? {};

  return {
    rooms,
    playback,
    community,
    library,
  };
}
