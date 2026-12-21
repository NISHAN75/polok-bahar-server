import { AppError } from '../utils/AppError.js';
import { isMobile } from '../utils/mobile.js';

const fail = (message) => { throw new AppError(400, message); };
const FIELDS = { name: 120, mobile: 30, altMobile: 30, address: 300, email: 254, type: 40, notes: 500 };
const REQUIRED = ['name', 'mobile'];

export const validateCustomer = (partial) => (req, res, next) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Invalid request');
  const extra = Object.keys(body).find((key) => key !== 'isActive' && !Object.hasOwn(FIELDS, key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);

  const data = {};
  for (const [field, max] of Object.entries(FIELDS)) {
    if (partial && body[field] === undefined) continue;
    const value = body[field] ?? '';
    if (typeof value !== 'string') fail(`${field} must be text`);
    data[field] = value.normalize('NFC').trim();
    if (data[field].length > max) fail(`${field} is too long`);
    if (REQUIRED.includes(field) && !data[field]) fail(`${field} is required`);
  }
  if (data.mobile && !isMobile(data.mobile)) fail('Invalid mobile');
  if (data.altMobile && !isMobile(data.altMobile)) fail('Invalid altMobile');
  if (data.email && !/^\S+@\S+\.\S+$/.test(data.email)) fail('Invalid email');
  if (body.isActive !== undefined) data.isActive = typeof body.isActive === 'boolean' ? body.isActive : fail('isActive must be true or false');
  if (!Object.keys(data).length) fail('Nothing to update');
  req.body = data;
  next();
};

export function validateCustomerQuery(req, res, next) {
  const query = {};
  for (const key of ['search', 'status', 'type', 'page', 'limit']) {
    const value = req.query[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || value.length > 80) fail(`Invalid ${key}`);
    query[key] = value.normalize('NFC').trim();
  }
  if (query.status && !['active', 'inactive'].includes(query.status)) fail('Invalid status');
  res.locals.query = query;
  next();
}