import http from 'node:http';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';
import { composeApp } from './compose.js';
import { createSecurityMiddleware, loadConfig, loadEnv } from './security.js';

export async function startServer(overrides = {}) {
  loadEnv();
  const config = loadConfig(overrides.env || process.env);

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(config.mongoUri);
  }

  const security = createSecurityMiddleware(config);
  const io = new SocketIOServer({
    cors: security.corsOptions,
  });

  const composed = await composeApp({
    config,
    io,
    mongooseInstance: mongoose,
    securityOptions: overrides.securityOptions,
  });

  await Promise.all(composed.features.map(({feature})=>feature.ready?.()));
  composed.ports.playback.restoreTimers(await composed.models.Room.find({status:'ACTIVE','playback.isPlaying':true}).lean());
  const httpServer = http.createServer(composed.app);
  io.attach(httpServer);

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(overrides.port ?? config.port, overrides.host, resolve);
  });

  const address = httpServer.address();
  const port = typeof address === 'object' && address ? address.port : config.port;

  async function stop() {
    await new Promise((resolve) => io.close(resolve));
    if (httpServer.listening) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }

  return {
    ...composed,
    httpServer,
    port,
    config,
    stop,
  };
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  try {
    const server = await startServer();
    console.log(`Server listening on http://localhost:${server.port}`);

    const shutdown = async (signal) => {
      console.log(`Received ${signal}, shutting down...`);
      try {
        await server.stop();
        process.exit(0);
      } catch (err) {
        console.error('Error during shutdown:', err);
        process.exit(1);
      }
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

