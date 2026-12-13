import { permissionsFor } from '../config/permissions.js';
import { User } from '../models/User.js';
import { verifyAccess } from '../services/token.service.js';
import { AppError } from '../utils/AppError.js';

export async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  let payload;
  try {
    if (scheme !== 'Bearer') throw new Error('missing');
    payload = verifyAccess(token);
  } catch {
    return next(new AppError(401, 'Authentication required'));
  }
  // Checked in the database so logout and deactivation take effect immediately.
  const user = await User.findById(payload.sub).select('+sessions');
  if (!user?.isActive || !user.sessions.some((s) => s.sid === payload.sid)) return next(new AppError(401, 'Authentication required'));
  req.user = user;
  return next();
}

export const authorize = (...roles) => (req, res, next) =>
  next(roles.includes(req.user?.role) ? undefined : new AppError(403, 'You do not have permission'));

export const checkPermission = (permission) => (req, res, next) =>
  next(req.user && permissionsFor(req.user).includes(permission) ? undefined : new AppError(403, 'You do not have permission'));