import { PURCHASE_STATUSES } from '../models/Purchase.js';
import { AppError } from '../utils/AppError.js';
import { PURITIES } from '../utils/goldRate.js';
import { toPoints } from '../utils/weight.js';

const fail = (message) => { throw new AppError(400, message); };
const isId = (v) => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);
const only = (object, allowed) => {
  if (!object || typeof object !== 'object' || Array.isArray(object)) fail('Invalid request');
  const extra = Object.keys(object).find((key) => !allowed.includes(key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);
};
const text = (value, label, max, required = false) => {
  if (value !== undefined && typeof value !== 'string') fail(`${label} must be text`);
  const clean = (value ?? '').normalize('NFC').trim();
  if (clean.length > max || (required && !clean)) fail(`Invalid ${label}`);
  return clean;
};
const money = (value, label, min) => (typeof value === 'number' && value >= min && value <= 1e8 && Number(value.toFixed(2)) === value ? value : fail(`Invalid ${label}`));
const weight = (value, label) => toPoints(value ?? {}) ?? fail(`Invalid ${label}`);

export const validateSupplier = (partial) => (req, res, next) => {
  const fields = { name: 120, mobile: 30, address: 300, email: 254, company: 120, notes: 500 };
  only(req.body, [...Object.keys(fields), 'isActive']);
  const data = {};
  for (const [field, max] of Object.entries(fields)) {
    if (partial && req.body[field] === undefined) continue;
    data[field] = text(req.body[field], field, max, ['name', 'mobile', 'address'].includes(field));
  }
  if (data.mobile && !/^\+?[0-9০-৯][0-9০-৯ ()-]{5,29}$/.test(data.mobile)) fail('Invalid mobile');
  if (data.email && !/^\S+@\S+\.\S+$/.test(data.email)) fail('Invalid email');
  if (req.body.isActive !== undefined) data.isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : fail('Invalid isActive');
  if (!Object.keys(data).length) fail('Nothing to update');
  req.body = data;
  next();
};

export function validatePurchase(req, res, next) {
  const body = req.body;
  only(body, ['supplierId', 'date', 'reference', 'notes', 'items']);
  if (!isId(body.supplierId)) fail('Choose a supplier');
  const { date } = body;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || !new Date(date).toISOString().startsWith(date)) fail('Invalid date');
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) fail('Send 1 to 50 items');
  const items = body.items.map((raw) => {
    only(raw, ['productId', 'description', 'purity', 'gold', 'gross', 'stone', 'ratePerGram', 'makingCharge']);
    if (!isId(raw.productId)) fail('Choose a product');
    if (!PURITIES.includes(raw.purity)) fail('Invalid purity');
    const points = weight(raw.gold, 'gold weight');
    if (!points) fail('Gold weight must be more than zero');
    return {
      productId: raw.productId, purity: raw.purity, points,
      description: text(raw.description, 'description', 200),
      grossPoints: raw.gross === undefined ? points : weight(raw.gross, 'gross weight'),
      stonePoints: weight(raw.stone, 'stone weight'),
      ratePerGram: money(raw.ratePerGram, 'gold rate', 0.01),
      makingCharge: money(raw.makingCharge ?? 0, 'making charge', 0),
    };
  });
  req.body = { supplierId: body.supplierId, date, reference: text(body.reference, 'reference', 80), notes: text(body.notes, 'notes', 500), items };
  next();
}

export function validateReason(req, res, next) {
  only(req.body, ['reason']);
  req.body = { reason: text(req.body.reason, 'reason', 300, true) };
  if (req.body.reason.length < 3) fail('Reason is too short');
  next();
}

export function validateListQuery(req, res, next) {
  const q = {};
  for (const key of ['search', 'supplier', 'status', 'from', 'to', 'page', 'limit']) {
    const value = req.query[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || value.length > 80) fail(`Invalid ${key}`);
    q[key] = value;
  }
  if (q.supplier && !isId(q.supplier)) fail('Invalid supplier');
  if (q.status && ![...PURCHASE_STATUSES, 'active', 'inactive'].includes(q.status)) fail('Invalid status');
  for (const key of ['from', 'to']) if (q[key] && !/^\d{4}-\d{2}-\d{2}$/.test(q[key])) fail(`Invalid ${key}`);
  res.locals.query = q;
  next();
}
