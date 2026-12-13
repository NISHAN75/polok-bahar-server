import { AppError } from '../utils/AppError.js';

export function validateLogin(req, res, next) {
  const { email, password, remember } = req.body ?? {};
  const valid = typeof email === 'string' && email.length <= 254 && /^\S+@\S+\.\S+$/.test(email.trim())
    && typeof password === 'string' && password.length > 0 && Buffer.byteLength(password) <= 72;
  if (!valid) return next(new AppError(400, 'Enter a valid email and password'));
  req.body = { email: email.trim().toLowerCase(), password, remember: remember === true };
  return next();
}