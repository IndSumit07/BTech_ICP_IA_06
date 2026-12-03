import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import mongoose from 'mongoose';
import {
  createSecurityMiddleware,
  errorHandler,
  notFoundHandler,
  ok,
} from './security.js';
import { createRoomStore } from './roomStore.js';
import * as roomsFeature from '../features/rooms/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FEATURES_DIR = path.resolve(__dirname, '../features');

export function roomChannel(code) {
  return String(code).trim().toUpperCase();
}

async function loadOptionalFeature(name) {
  const indexPath = path.join(FEATURES_DIR, name, 'index.js');
  if (!fs.existsSync(indexPath)) {
    return null;
  }
  const mod = await import(pathToFileURL(indexPath).href);
  return typeof mod.createFeature === 'function' ? mod : null;
}

export function mergeRoomFields(featureModules) {
  const merged = {};
  for (const { name, mod } of featureModules) {
    if (!mod?.roomFields || typeof mod.roomFields !== 'object') {
      continue;
    }
    for (const [field, definition] of Object.entries(mod.roomFields)) {
      if (Object.hasOwn(merged, field)) {
        throw new Error(`Duplicate Room schema field "${field}" exported by feature "${name}"`);
      }
      merged[field] = definition;
    }
  }
  return merged;
}

export async function composeApp({ config, io, mongooseInstance = mongoose, securityOptions } = {}) {
  const featureModules = [{ name: 'rooms', mod: roomsFeature }];
  for (const optionalName of ['library', 'community', 'playback']) {
    const mod = await loadOptionalFeature(optionalName);
    if (mod) {
      featureModules.push({ name: optionalName, mod });
    }
  }

  const mergedFields = mergeRoomFields(featureModules);
  const roomSchema = new mongooseInstance.Schema(mergedFields, { timestamps: true });

  let RoomModel;
  if (mongooseInstance.models.Room) {
    mongooseInstance.deleteModel('Room');
  }
  RoomModel = mongooseInstance.model('Room', roomSchema);

  const ports = {};
  const roomStore = createRoomStore({ getRoomModel: () => RoomModel });

  function publish(code, event, payload) {
    if (!io || !code) return;
    io.to(roomChannel(code)).emit(event, payload);
  }

  const db = mongooseInstance.connection;
  if (db && !db.base) {
    db.base = mongooseInstance;
  }

  const ctx = {
    config,
    db,
    mongoose: mongooseInstance,
    models: { Room: RoomModel },
    ports,
    roomStore,
    publish,
    roomChannel,
  };

  const security = createSecurityMiddleware(config, securityOptions);
  ctx.security = security;

  const app = express();
  if (config.behindRenderProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(security.helmetMiddleware);
  app.use(security.corsMiddleware);
  app.use(express.json({ limit: '1mb' }));

  const router = express.Router();
  router.use(security.apiLimiter);

  const createdFeatures = [];
  for (const { name, mod } of featureModules) {
    if (typeof mod.createFeature !== 'function') continue;
    const feature = await mod.createFeature(ctx);
    createdFeatures.push({ name, feature });
    if (feature?.ports) {
      ports[name] = feature.ports;
    }
  }

  if (ctx.authGuards?.optionalAuth) {
    router.use(ctx.authGuards.optionalAuth);
  }

  if (io && ctx.authGuards?.socketAuthMiddleware) {
    io.use(ctx.authGuards.socketAuthMiddleware);
  }

  const noopRoomTarget = { emit() {}, fetchSockets: async () => [] };
  const socketServer = io || {
    use() {},
    on() {},
    to() {
      return noopRoomTarget;
    },
    in() {
      return noopRoomTarget;
    },
    fetchSockets: async () => [],
  };

  for (const { feature } of createdFeatures) {
    if (typeof feature?.register === 'function') {
      await feature.register({ router, io: socketServer });
    }
  }

  router.get('/health', (_req, res) => {
    ok(res, {
      status: 'ok',
      features: createdFeatures.map((item) => item.name),
      timestamp: Date.now(),
    });
  });

  app.use('/api/v1', router);
  const dist = path.resolve(__dirname, '../../../client/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^\/(?!api(?:\/|$)).*/, (_req,res)=>res.sendFile(path.join(dist,'index.html')));
  }
  app.use(notFoundHandler);
  app.use(errorHandler);

  return {
    app,
    router,
    io,
    models: ctx.models,
    ports,
    roomStore,
    features: createdFeatures,
    ctx,
  };
}
