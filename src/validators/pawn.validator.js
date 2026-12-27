import { MAX_PAWN_ITEMS, PAWN_STATUSES } from '../models/Pawn.js';
import { AppError } from '../utils/AppError.js';
import { METALS, puritiesOf } from '../utils/metal.js';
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
  only(body, ['customerId', 'pawnDate', 'items', 'loanAmount', 'interestRate', 'notes', 'book']);
  const book = body.book ?? 1;
  if (book !== 1 && book !== 2) fail('Invalid book');
  if (typeof body.customerId !== 'string' || !/^[a-f\d]{24}$/i.test(body.customerId)) fail('Select a customer');
  if (!isDate(body.pawnDate)) fail('Invalid pawnDate');
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > MAX_PAWN_ITEMS) fail(`Add 1 to ${MAX_PAWN_ITEMS} items`);

  const items = body.items.map((item) => {
    if (!isObject(item)) fail('Invalid item');
    only(item, ['_id', 'name', 'description', 'metal', 'purity', 'weight']);
    if (item._id !== undefined && !/^[a-f\d]{24}$/i.test(item._id)) fail('Invalid item');
    const purity = item.purity ?? '';
    const metal = item.metal ?? 'gold';
    if (!METALS.includes(metal)) fail('Invalid metal');
    if (purity && !puritiesOf(metal).includes(purity)) fail('Invalid purity');
    const points = isObject(item.weight) ? toPoints(item.weight) : null;
    if (!points) fail('Invalid weight');
    return { ...(item._id && { _id: item._id }), name: text(item.name, 'name', 120, true), description: text(item.description, 'description', 500), metal, purity, points };
  });

  const amount = body.loanAmount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 1 || amount > 100000000000
    || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) fail('Invalid loanAmount');

  // The shop rate is 4% a month; a different rate can be set for one pawn.
  const interestRateBp = body.interestRate === undefined ? 400 : rateToBp(body.interestRate);
  req.body = { book, customerId: body.customerId, pawnDate: body.pawnDate, items, loanAmount: amount, interestRateBp, notes: text(body.notes, 'notes', 500) };
  next();
}

const reasonOf = (value) => text(value, 'reason', 300, true);

// Same rules as a new pawn (the customer cannot be changed), plus the reason for the correction.
export function validatePawnEdit(req, res, next) {
  if (!isObject(req.body)) fail('Invalid request');
  const { reason, ...rest } = req.body;
  if ('customerId' in rest) fail('Unexpected field: customerId');
  if ('book' in rest) fail('Unexpected field: book');
  if (rest.interestRate === undefined) fail('Invalid interest rate');
  req.body = { ...rest, customerId: '0'.repeat(24) };
  validatePawn(req, res, () => {});
  const { customerId, book, ...data } = req.body;
  req.body = { ...data, reason: reasonOf(reason) };
  next();
}

export function validateCancel(req, res, next) {
  if (!isObject(req.body)) fail('Invalid request');
  only(req.body, ['reason']);
  req.body = { reason: reasonOf(req.body.reason) };
  next();
}

export function validatePawnQuery(req, res, next) {
  const query = {};
  for (const key of ['search', 'status', 'page', 'limit', 'book']) {
    const value = req.query[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || value.length > 80) fail(`Invalid ${key}`);
    query[key] = value.normalize('NFC').trim();
  }
  if (query.status && !PAWN_STATUSES.includes(query.status)) fail('Invalid status');
  res.locals.query = query;
  next();
}