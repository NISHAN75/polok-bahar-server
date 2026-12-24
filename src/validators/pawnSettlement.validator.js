import { AppError } from '../utils/AppError.js';

const fail = (message) => { throw new AppError(400, message); };
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const only = (object, allowed) => {
  const extra = Object.keys(object).find((key) => !allowed.includes(key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);
};
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const text = (value, field, max) => {
  if (value !== undefined && typeof value !== 'string') fail(`${field} must be text`);
  const clean = (value ?? '').normalize('NFC').trim();
  if (clean.length > max) fail(`${field} is too long`);
  return clean;
};

// GET /settlement?date=YYYY-MM-DD (date optional: today)
export function validateSettlementQuery(req, res, next) {
  const { date } = req.query;
  if (date !== undefined && !isDate(date)) fail('Invalid date');
  res.locals.query = { date };
  next();
}

// Settle: { date?, note? }
export function validateSettle(req, res, next) {
  const body = req.body ?? {};
  if (!isObject(body)) fail('Invalid request');
  only(body, ['date', 'note']);
  if (body.date !== undefined && !isDate(body.date)) fail('Invalid date');
  req.body = { date: body.date, note: text(body.note, 'note', 300) };
  next();
}

// Return gold: { date, itemIds: [...], receivedBy?, note? }
export function validateReturn(req, res, next) {
  const body = req.body;
  if (!isObject(body)) fail('Invalid request');
  only(body, ['date', 'itemIds', 'receivedBy', 'note']);
  if (!isDate(body.date)) fail('Invalid date');
  if (!Array.isArray(body.itemIds) || !body.itemIds.length || body.itemIds.length > 20
    || body.itemIds.some((id) => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id))) fail('Select the items to return');
  req.body = { date: body.date, itemIds: body.itemIds, receivedBy: text(body.receivedBy, 'receivedBy', 120), note: text(body.note, 'note', 300) };
  next();
}