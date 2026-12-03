import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ENV_PATH = path.resolve(__dirname, '../../.env');

export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function httpError(status, code, message, details) {
  return new AppError(status, code, message, details);
}

export function loadEnv(envPath = DEFAULT_ENV_PATH) {
  dotenv.config({ path: envPath, override: false });
}

export function loadConfig(env = process.env) {
  const mongoUri = (env.MONGO_URI || '').trim();
  const jwtSecret = (env.JWT_SECRET || '').trim();

  if (!mongoUri) {
    throw new Error('Missing required environment variable: MONGO_URI');
  }
  if (!jwtSecret) {
    throw new Error('Missing required environment variable: JWT_SECRET');
  }

  const rawPort = Number.parseInt(env.PORT || '5000', 10);
  const port = Number.isInteger(rawPort) && rawPort > 0 ? rawPort : 5000;

  const rawTtl = Number.parseInt(env.STREAM_URL_TTL_SEC || '3600', 10);
  const streamUrlTtlSec = Number.isInteger(rawTtl) && rawTtl > 0 ? rawTtl : 3600;

  const isPulseSyncRender = env.RENDER_EXTERNAL_HOSTNAME === 'pulse-sync-k4q9.onrender.com';
  const clientUrls = (env.CLIENT_URL || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (isPulseSyncRender) clientUrls.unshift('https://pulse-sync-mu.vercel.app');

  return {
    nodeEnv: env.NODE_ENV || 'development',
    port,
    clientUrls: clientUrls.length ? [...new Set(clientUrls)] : ['http://localhost:5173'],
    behindRenderProxy: env.RENDER === 'true',
    mongoUri,
    jwtSecret,
    jwtExpiresIn: (env.JWT_EXPIRES_IN || '7d').trim(),
    cloudinaryUrl: (env.CLOUDINARY_URL || '').trim(),
    streamUrlTtlSec,
  };
}

export function requireUploadConfig(config) {
  if (!config?.cloudinaryUrl) {
    throw httpError(
      500,
      'UPLOAD_NOT_CONFIGURED',
      'Upload storage is not configured. Set CLOUDINARY_URL in server/.env.'
    );
  }
  return config.cloudinaryUrl;
}

export function ok(res, data, message, status = 200) {
  const body = { success: true, data };
  if (message) {
    body.message = message;
  }
  return res.status(status).json(body);
}

export function created(res, data, message) {
  return ok(res, data, message, 201);
}

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(
        httpError(400, 'VALIDATION_ERROR', issues[0]?.message || 'Invalid request body', issues)
      );
    }
    req.body = parsed.data;
    return next();
  };
}

export function validateQuery(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(
        httpError(400, 'VALIDATION_ERROR', issues[0]?.message || 'Invalid query parameters', issues)
      );
    }
    req.validatedQuery = parsed.data;
    return next();
  };
}

export function escapeHtml(value) {
  if (typeof value !== 'string') return '';
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function createSecurityMiddleware(config, options = {}) {
  const allowedOrigins = new Set(config.clientUrls);
  if (config.nodeEnv !== 'production') {
    allowedOrigins.add(`http://localhost:${config.port}`);
    allowedOrigins.add(`http://127.0.0.1:${config.port}`);
  }

  const corsOptions = {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin) || allowedOrigins.has('*')) {
        return callback(null, true);
      }
      return callback(httpError(403, 'CORS_ORIGIN_DENIED', 'Origin is not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };

  const rateLimitResponse = (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT',
        message: 'Too many requests. Please try again shortly.',
      },
    });
  };

  const apiLimiter = rateLimit({
    windowMs: options.apiWindowMs ?? 60_000,
    limit: options.apiLimit ?? 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: rateLimitResponse,
  });

  const authLimiter = rateLimit({
    windowMs: options.authWindowMs ?? 15 * 60_000,
    limit: options.authLimit ?? 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: rateLimitResponse,
  });

  return {
    helmetMiddleware: helmet(),
    corsMiddleware: cors(corsOptions),
    corsOptions,
    apiLimiter,
    authLimiter,
  };
}

export function normalizeError(err) {
  if (!err) {
    return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
  }

  if (err instanceof ZodError) {
    const issues = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: issues[0]?.message || 'Validation failed',
      details: issues,
    };
  }

  if (err.name === 'ValidationError' && err.errors) {
    const details = Object.values(err.errors).map((e) => ({
      path: e.path,
      message: e.message,
    }));
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: details[0]?.message || 'Validation failed',
      details,
    };
  }

  if (err.code === 11000) {
    return {
      status: 409,
      code: 'CONFLICT',
      message: 'Resource already exists',
    };
  }

  if (err.name === 'CastError') {
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Invalid identifier format',
    };
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return {
      status: 401,
      code: 'UNAUTHORIZED',
      message: err.name === 'TokenExpiredError' ? 'Session expired' : 'Invalid authentication token',
    };
  }

  if (err.name === 'MulterError') {
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: err.message || 'Invalid file upload',
    };
  }

  if (err.type === 'entity.parse.failed') {
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Malformed JSON request body',
    };
  }

  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  const code =
    typeof err.code === 'string' && err.code
      ? err.code
      : ({
          400: 'VALIDATION_ERROR',
          401: 'UNAUTHORIZED',
          403: 'FORBIDDEN',
          404: 'NOT_FOUND',
          409: 'CONFLICT',
          429: 'RATE_LIMIT',
        }[status] || 'INTERNAL_ERROR');

  const message = status >= 500 ? 'Internal server error' : err.message || 'Request failed';
  return {
    status,
    code,
    message,
    ...(err.details !== undefined ? { details: err.details } : {}),
  };
}

export function notFoundHandler(_req, res) {
  return res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'Endpoint not found',
    },
  });
}

export function errorHandler(err, _req, res, _next) {
  const normalized = normalizeError(err);
  const errorPayload = {
    code: normalized.code,
    message: normalized.message,
  };
  if (normalized.details !== undefined) {
    errorPayload.details = normalized.details;
  }
  return res.status(normalized.status).json({
    success: false,
    error: errorPayload,
  });
}

export function signAccessToken(user, config) {
  const jti = user.jti || randomUUID();
  const payload = {
    sub: String(user.id || user._id || user.userId),
    role: user.role || 'USER',
    name: user.name,
    jti,
  };
  return {
    token: jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn }),
    jti,
  };
}

export function verifyAccessToken(token, config) {
  return jwt.verify(token, config.jwtSecret);
}

export function extractBearerToken(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match ? match[1].trim() : null;
}

export function createAuthGuards({ config, userStore, tokenRevocationStore }) {
  async function authenticateToken(token) {
    if (!token || typeof token !== 'string') {
      throw httpError(401, 'UNAUTHORIZED', 'Authentication token is required');
    }

    const decoded = verifyAccessToken(token, config);
    if (!decoded?.sub || !decoded?.jti) {
      throw httpError(401, 'UNAUTHORIZED', 'Invalid authentication token');
    }

    if (tokenRevocationStore) {
      const revoked = await tokenRevocationStore.isRevoked(decoded.jti);
      if (revoked) {
        throw httpError(401, 'TOKEN_REVOKED', 'Session has ended. Please sign in again.');
      }
    }

    const user = await userStore.findById(decoded.sub);
    if (!user) {
      throw httpError(401, 'UNAUTHORIZED', 'User account not found');
    }
    if (user.isBanned) {
      throw httpError(403, 'FORBIDDEN', 'Account is suspended');
    }

    return {
      id: String(user._id || user.id),
      userId: String(user._id || user.id),
      name: user.name,
      email: user.email,
      role: user.role,
      jti: decoded.jti,
      exp: decoded.exp,
    };
  }

  const requireAuth = asyncHandler(async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    req.user = await authenticateToken(token);
    req.authToken = token;
    next();
  });

  const optionalAuth = asyncHandler(async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (token) {
      req.user = await authenticateToken(token);
      req.authToken = token;
    }
    next();
  });

  function socketAuthMiddleware(socket, next) {
    const token =
      typeof socket.handshake?.auth?.token === 'string'
        ? socket.handshake.auth.token.trim()
        : extractBearerToken(socket.handshake?.headers?.authorization);

    authenticateToken(token)
      .then((user) => {
        socket.data.user = user;
        socket.data.userId = user.userId;
        socket.data.jti = user.jti;
        next();
      })
      .catch((err) => {
        const normalized = normalizeError(err);
        const socketErr = new Error(normalized.message);
        socketErr.data = {
          code: normalized.code,
          status: normalized.status,
        };
        next(socketErr);
      });
  }

  return {
    authenticateToken,
    requireAuth,
    optionalAuth,
    socketAuthMiddleware,
  };
}
