import { AppError } from '../utils/AppError.js';

const fail = (message) => { throw new AppError(400, message); };
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const only = (object, allowed) => {
  const extra = Object.keys(object).find((key) => !allowed.includes(key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);
};
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const isAmount = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0.01 && v <= 100000000000
  && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const text = (value, field, max) => {
  if (value !== undefined && typeof value !== 'string') fail(`${field} must be text`);
  const clean = (value ?? '').normalize('NFC').trim();
  if (clean.length > max) fail(`${field} is too long`);
  return clean;
};

// Receive a payment: { date, amount, note? }
export function validatePayment(req, res, next) {
  const body = req.body;
  if (!isObject(body)) fail('Invalid request');
  only(body, ['date', 'amount', 'note']);
  if (!isDate(body.date)) fail('Invalid date');
  if (!isAmount(body.amount)) fail('Invalid amount');
  req.body = { date: body.date, amount: body.amount, note: text(body.note, 'note', 300) };
  next();
}

// Correct a payment: { amount?, date?, reason? } with at least one of amount or date.
export function validatePaymentEdit(req, res, next) {
  const body = req.body;
  if (!isObject(body)) fail('Invalid request');
  only(body, ['date', 'amount', 'reason']);
  if (body.date === undefined && body.amount === undefined) fail('Nothing to change');
  if (body.date !== undefined && !isDate(body.date)) fail('Invalid date');
  if (body.amount !== undefined && !isAmount(body.amount)) fail('Invalid amount');
  req.body = { date: body.date, amount: body.amount, reason: text(body.reason, 'reason', 300) };
  next();
}