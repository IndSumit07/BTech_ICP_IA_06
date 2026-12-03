import {randomUUID} from 'node:crypto';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import {
  asyncHandler,
  created,
  httpError,
  ok,
  signAccessToken,
  validateBody,
} from '../../app/security.js';
import { toSafeUser } from './models.js';

export const registerSchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(50, 'Name must be at most 50 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Enter a valid email address')
    .max(120, 'Email is too long'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

export const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Enter a valid email address'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required')
    .max(128, 'Password is too long'),
});

export function createAuthService({
  User,
  RevokedToken,
  config,
  bcryptRounds = 10,
  onTokenRevoked,
}) {
  async function register({ name, email, password }) {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      throw httpError(409, 'CONFLICT', 'An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(password, bcryptRounds);
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'USER',
    });

    const safeUser = toSafeUser(user);
    const { token } = signAccessToken(safeUser, config);
    return { token, user: safeUser };
  }

  async function login({ email, password }) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      throw httpError(401, 'UNAUTHORIZED', 'Invalid email or password');
    }

    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) {
      throw httpError(401, 'UNAUTHORIZED', 'Invalid email or password');
    }

    if (user.isBanned) {
      throw httpError(403, 'FORBIDDEN', 'Account is suspended');
    }

    const safeUser = toSafeUser(user);
    const { token } = signAccessToken(safeUser, config);
    return { token, user: safeUser };
  }

  async function logout({ userId, jti, exp }) {
    if (jti && RevokedToken) {
      const expiresAt = exp
        ? new Date(exp * 1000)
        : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await RevokedToken.findOneAndUpdate(
        { jti },
        { jti, userId: String(userId), expiresAt },
        { upsert: true, new: true }
      );
    }

    if (typeof onTokenRevoked === 'function' && jti) {
      await onTokenRevoked(jti, String(userId));
    }

    return { loggedOut: true };
  }

  async function getMe(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw httpError(401, 'UNAUTHORIZED', 'User account not found');
    }
    if (user.isBanned) {
      throw httpError(403, 'FORBIDDEN', 'Account is suspended');
    }
    return { user: toSafeUser(user) };
  }

  return {
    register,
    login,
    logout,
    getMe,
  };
}

export function registerAuthRoutes({ router, authService, requireAuth, authLimiter }) {
  const limitMiddleware = authLimiter ? [authLimiter] : [];

  router.post('/auth/guest', ...limitMiddleware, validateBody(registerSchema.pick({name:true})),
    asyncHandler(async (req,res)=>{
      const session=await authService.register({name:req.body.name,email:randomUUID()+'@guest.invalid',password:randomUUID()});
      return created(res,session,'Guest session started');
    }));
  router.post(
    '/auth/register',
    ...limitMiddleware,
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const result = await authService.register(req.body);
      return created(res, result, 'Account created');
    })
  );

  router.post(
    '/auth/login',
    ...limitMiddleware,
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const result = await authService.login(req.body);
      return ok(res, result, 'Signed in');
    })
  );

  router.post(
    '/auth/logout',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await authService.logout({
        userId: req.user.userId,
        jti: req.user.jti,
        exp: req.user.exp,
      });
      return ok(res, result, 'Signed out');
    })
  );

  router.get(
    '/auth/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await authService.getMe(req.user.userId);
      return ok(res, result);
    })
  );
}
