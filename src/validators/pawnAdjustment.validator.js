import { AppError } from '../utils/AppError.js';
import { rateToBp } from '../utils/pawnInterest.js';

const fail = (message) => { throw new AppError(400, message); };

// { principal?, interestRate?, reason } with at least one of principal or interestRate.
export function validateAdjustment(req, res, next) {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Invalid request');
  const extra = Object.keys(body).find((key) => !['principal', 'interestRate', 'reason'].includes(key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);
  const { principal, interestRate, reason } = body;
  if (principal === undefined && interestRate === undefined) fail('Nothing to change');
  if (principal !== undefined && !(typeof principal === 'number' && principal >= 0 && principal <= 100000000000
    && Math.abs(principal * 100 - Math.round(principal * 100)) < 1e-6)) fail('Invalid principal');
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 300) fail('Enter the reason (up to 300 letters)');
  req.body = { principal, rateBp: interestRate === undefined ? undefined : rateToBp(interestRate), reason: reason.trim() };
  next();
}
