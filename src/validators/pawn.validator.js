import { MAX_PAWN_ITEMS, PAWN_STATUSES } from '../models/Pawn.js';
import { AppError } from '../utils/AppError.js';
import { PURITIES } from '../utils/goldRate.js';
import { rateToBp } from '../utils/pawnInterest.js';
import { toPoints } from '../utils/weight.js';

const fail = (message) => { throw new AppError(400, message); };
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const only = (object, allowed) => {
  const extra = Object.keys(object).find((key) => !allowed.includes(key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);
};

const text = (value, field, max, required = false) => {
  if (value !== undefined && typeof value !== 'string') fail(`${field} must be text`);
  const clean = (value ?? '').normalize('NFC').trim();
  if (required && !clean) fail(`${field} is required`);
  if (clean.length > max) fail(`${field} is too long`);
  return clean;
};

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

export function validatePawn(req, res, next) {
  const body = req.body;
  if (!isObject(body)) fail('Invalid request');
  only(body, ['customerId', 'pawnDate', 'items', 'loanAmount', 'interestRate', 'notes']);
  if (typeof body.customerId !== 'string' || !/^[a-f\d]{24}$/i.test(body.customerId)) fail('Select a customer');
  if (!isDate(body.pawnDate)) fail('Invalid pawnDate');
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > MAX_PAWN_ITEMS) fail(`Add 1 to ${MAX_PAWN_ITEMS} items`);

  const items = body.items.map((item) => {
    if (!isObject(item)) fail('Invalid item');
    only(item, ['name', 'description', 'purity', 'weight']);
    const purity = item.purity ?? '';
    if (purity && !PURITIES.includes(purity)) fail('Invalid purity');
    const points = isObject(item.weight) ? toPoints(item.weight) : null;
    if (!points) fail('Invalid weight');
    return { name: text(item.name, 'name', 120, true), description: text(item.description, 'description', 500), purity, points };
  });

  const amount = body.loanAmount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 1 || amount > 100000000000
    || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) fail('Invalid loanAmount');

    // The shop rate is 4% a month; a different rate can be set for one pawn.
  const interestRateBp = body.interestRate === undefined ? 400 : rateToBp(body.interestRate);
  req.body = { customerId: body.customerId, pawnDate: body.pawnDate, items, loanAmount: amount, interestRateBp, notes: text(body.notes, 'notes', 500) };
  next();
}

export function validatePawnQuery(req, res, next) {
  const query = {};
  for (const key of ['search', 'status', 'page', 'limit']) {
    const value = req.query[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || value.length > 80) fail(`Invalid ${key}`);
    query[key] = value.normalize('NFC').trim();
  }
  if (query.status && !PAWN_STATUSES.includes(query.status)) fail('Invalid status');
  res.locals.query = query;
  next();
}