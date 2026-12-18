import { AppError } from '../utils/AppError.js';
import { PURITIES } from '../utils/goldRate.js';
import { SETTABLE_STATUSES } from '../utils/stock.js';
import { toPoints } from '../utils/weight.js';

const fail = (message) => { throw new AppError(400, message); };

// The client sends the NET gold weight as { vori, ana, roti, point }.
// It is stored as gross weight with no stone, so net = gross - 0.
function readItem(raw, partial) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('Invalid item');
  const item = {};
  if (raw.purity !== undefined) item.purity = PURITIES.includes(raw.purity) ? raw.purity : fail('Invalid purity');
  if (raw.net !== undefined || !partial) {
    const points = toPoints(raw.net);
    if (points === null || points <= 0) fail('Invalid net weight (vori 0-1000, ana 0-15, roti 0-5, point 0-9, more than zero)');
    item.grossPoints = points;
    item.stonePoints = 0;
  }
  if (raw.barcode !== undefined) {
    if (raw.barcode !== '' && !/^[A-Za-z0-9-]{4,40}$/.test(raw.barcode)) fail('Invalid barcode');
    item.barcode = raw.barcode || undefined;
  }
  return item;
}

export function validateNewItems(req, res, next) {
  const list = req.body?.items;
  if (!Array.isArray(list) || list.length < 1 || list.length > 50) fail('Send 1 to 50 items');
  req.body = { items: list.map((raw) => readItem(raw, false)) };
  next();
}

export function validateItemChange(req, res, next) {
  const item = readItem(req.body, true);
  if (!Object.keys(item).length) fail('Nothing to update');
  req.body = item;
  next();
}
export function validateItemStatus(req, res, next) {
  const { status, note } = req.body ?? {};
  if (!SETTABLE_STATUSES.includes(status)) fail('Invalid status');
  if (typeof note !== 'string' || !note.trim() || note.trim().length > 300) fail('A note of up to 300 characters is required');
  req.body = { status, note: note.trim() };
  next();
}