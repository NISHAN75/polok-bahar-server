import { AppError } from '../utils/AppError.js';

const fail = (message) => { throw new AppError(400, message); };
const FIELDS = ['from', 'to', 'page', 'limit', 'all'];

// A real calendar day in Bangladesh (UTC+6). "2026-02-31" is refused.
function day(value, label, time) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`${label} must look like 2026-01-31`);
  const date = new Date(`${value}T${time}+06:00`);
  if (Number.isNaN(date.getTime()) || date.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) !== value) fail(`${label} is not a real date`);
  return date;
}

export function validateReportQuery(req, res, next) {
  const query = req.query;
  if (Object.keys(query).some((key) => !FIELDS.includes(key))) fail('Unexpected field');
  const from = day(query.from, 'from', '00:00:00.000');
  const to = day(query.to, 'to', '23:59:59.999');
  if (from > to) fail('"from" cannot be after "to"');
  for (const key of ['page', 'limit']) if (query[key] !== undefined && !/^\d{1,5}$/.test(query[key])) fail(`Invalid ${key}`);
  if (query.all !== undefined && query.all !== '1') fail('Invalid all');
  res.locals.query = { from, to, page: query.page, limit: query.limit, all: query.all === '1' };
  next();
}
