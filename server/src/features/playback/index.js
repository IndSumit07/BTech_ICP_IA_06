import { roomFields } from './state.js';
import { createPlaybackTimer } from './timer.js';
import { createPlaybackService } from './handlers.js';

export { roomFields };

export function createFeature(ctx = {}) {
  const now = ctx.now ?? (() => Date.now());
  const timer = ctx.timer ?? createPlaybackTimer({ now });
  const ports = ctx.ports ?? {};

  const service = createPlaybackService({ ports, timer, now });

  return {
    roomFields,
    ports: {
      advance: service.advance,
      view: service.view,
      restoreTimers: service.restoreTimers,
    },
    register({ io } = {}) {
      if (io) {
        service.registerSocketHandlers(io);
      }
    },
  };
}
