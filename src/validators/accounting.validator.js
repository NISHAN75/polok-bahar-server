import { ACCOUNTS, ENTRY_TYPES } from '../models/AccountEntry.js';
import { AppError } from '../utils/AppError.js';

const fail = (message) => { throw new AppError(400, message); };
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const only = (body, allowed) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Invalid request');
  if (Object.keys(body).some((key) => !allowed.includes(key))) fail('Unexpected field');
};
const text = (value, max, required = false) => {
  if (value !== undefined && typeof value !== 'string') fail('Invalid text');
  const clean = (value ?? '').normalize('NFC').trim();
  if (clean.length > max || (required && !clean)) fail('Invalid text');
  return clean;
};

export function validateEntry(req, res, next) {
  only(req.body, ['date', 'type', 'account', 'category', 'amount', 'note']);
  const { date, type, account, amount } = req.body;
  if (!isDate(date)) fail('Invalid date');
  if (!ENTRY_TYPES.includes(type)) fail('Invalid type');
  if (!ACCOUNTS.includes(account)) fail('Invalid account');
  if (typeof amount !== 'number' || !(amount >= 0.01 && amount <= 100000000000) || Number(amount.toFixed(2)) !== amount) fail('Invalid amount');
  const needsCategory = type === 'income' || type === 'expense';
  req.body = { date, type, account, amount, category: text(req.body.category, 60, needsCategory), note: text(req.body.note, 300) };
  next();
}

export function validateCancelEntry(req, res, next) {
  only(req.body, ['reason']);
  req.body = { reason: text(req.body.reason, 300, true) };
  next();
}

export function validateRange(req, res, next) {
  const { from, to, account = '', type } = req.query;
  if (!isDate(from) || !isDate(to) || from > to) fail('Invalid date range');
  if (account && !ACCOUNTS.includes(account)) fail('Invalid account');
  if (type !== undefined && !ENTRY_TYPES.includes(type)) fail('Invalid type');
  res.locals.query = { from, to, account, type };
  next();
}
