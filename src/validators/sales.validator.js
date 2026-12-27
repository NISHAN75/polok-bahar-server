import { INVOICE_STATUSES, MAX_INVOICE_ITEMS } from '../models/SalesInvoice.js';
import { AppError } from '../utils/AppError.js';
import { PURITIES } from '../utils/goldRate.js';
import { METALS } from '../utils/metal.js';

const fail = (message) => { throw new AppError(400, message); };
const isId = (value) => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const PHONE = /^\+?[0-9][0-9 ()-]{5,29}$/;
const SORTS = ['createdAt', 'invoiceNo', 'grandTotal'];

// Only the listed fields are accepted. A price, a total or anything else a client adds is refused, not ignored.
function onlyFields(object, allowed) {
  const extra = Object.keys(object).find((key) => !allowed.includes(key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);
}

function text(value, label, max) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') fail(`${label} must be text`);
  const clean = value.normalize('NFC').trim();
  if (clean.length > max) fail(`${label} is too long`);
  if (/[\u0000-\u001F\u007F]/.test(clean)) fail(`${label} has invalid characters`);
  return clean;
}

export function validateNewSale(req, res, next) {
  const body = req.body;
  if (!isObject(body)) fail('Invalid request');
  onlyFields(body, ['itemIds', 'customer', 'customerId', 'isWalkIn']);

  const { itemIds, customer: rawCustomer, customerId, isWalkIn } = body;
  if (!Array.isArray(itemIds) || itemIds.length < 1 || itemIds.length > MAX_INVOICE_ITEMS) fail(`Choose 1 to ${MAX_INVOICE_ITEMS} items`);
  if (!itemIds.every(isId)) fail('Invalid item id');
  const ids = itemIds.map((id) => id.toLowerCase());
  if (new Set(ids).size !== ids.length) fail('The same item cannot be added twice');

  if (isWalkIn !== undefined && typeof isWalkIn !== 'boolean') fail('isWalkIn must be true or false');
  if (rawCustomer !== undefined && rawCustomer !== null && !isObject(rawCustomer)) fail('Invalid customer');
  const raw = rawCustomer ?? {};
  onlyFields(raw, ['name', 'phone', 'address']);
  const customer = { name: text(raw.name, 'Customer name', 120), phone: text(raw.phone, 'Customer phone', 30), address: text(raw.address, 'Customer address', 300) };
  // Bangla digits are stored as 0-9.
  customer.phone = customer.phone.replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d));
  if (customer.phone && !PHONE.test(customer.phone)) fail('Invalid customer phone');

  // A saved customer is sent as an id only: the server copies the details itself.
  if (customerId !== undefined) {
    if (!isId(customerId)) fail('Invalid customer id');
    if (rawCustomer) fail('Send either customerId or customer details, not both');
    if (isWalkIn === true) fail('A walk-in sale cannot have customer details');
    req.body = { itemIds: ids, customerId };
    return next();
  }

  const named = Boolean(customer.name || customer.phone);
  if (customer.address && !named) fail('A customer name or phone is required with an address');
  if (isWalkIn === true && named) fail('A walk-in sale cannot have customer details');
  if (isWalkIn === false && !named) fail('A customer name or phone is required when the sale is not a walk-in');

  req.body = { itemIds: ids, customer };
  next();
}

export function validateCancel(req, res, next) {
  if (!isObject(req.body)) fail('A cancellation reason is required');
  onlyFields(req.body, ['reason']);
  const reason = typeof req.body.reason === 'string' ? req.body.reason.normalize('NFC').trim() : '';
  if (reason.length < 3 || reason.length > 300) fail('A cancellation reason of 3 to 300 characters is required');
  req.body = { reason };
  next();
}

// Query values come from the URL, so each one must be a single plain string.
function readQuery(query, fields) {
  const clean = {};
  for (const field of fields) {
    const value = query[field];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string') fail(`Invalid ${field}`);
    clean[field] = value.normalize('NFC').trim();
  }
  return clean;
}

function readPaging(clean) {
  for (const field of ['page', 'limit']) if (clean[field] !== undefined && !/^\d{1,5}$/.test(clean[field])) fail(`Invalid ${field}`);
  return { page: clean.page, limit: clean.limit };
}

function readSearch(clean) {
  if (clean.search && clean.search.length > 80) fail('Search is too long');
  return clean.search;
}

// A business day in Bangladesh as a Date. "2026-02-31" is refused instead of rolling over to March.
function readDay(value, label, time) {
  if (value === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`${label} must look like 2026-01-31`);
  const date = new Date(`${value}T${time}+06:00`);
  if (Number.isNaN(date.getTime()) || date.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) !== value) fail(`${label} is not a real date`);
  return date;
}

export function validatePosQuery(req, res, next) {
  const clean = readQuery(req.query, ['search', 'category', 'metal', 'purity', 'page', 'limit']);
  if (clean.category !== undefined && !isId(clean.category)) fail('Invalid category');
  if (clean.purity !== undefined && !PURITIES.includes(clean.purity)) fail('Invalid purity');
  res.locals.query = { search: readSearch(clean), category: clean.category, metal: METALS.includes(clean.metal) ? clean.metal : undefined, purity: clean.purity, ...readPaging(clean) };
  next();
}

export function validateSalesQuery(req, res, next) {
  const clean = readQuery(req.query, ['search', 'status', 'from', 'to', 'sort', 'order', 'page', 'limit']);
  const status = clean.status ?? 'all';
  if (status !== 'all' && !INVOICE_STATUSES.includes(status)) fail('Invalid status');
  const sort = clean.sort ?? 'createdAt';
  if (!SORTS.includes(sort)) fail('Invalid sort');
  const order = clean.order ?? 'desc';
  if (!['asc', 'desc'].includes(order)) fail('Invalid order');
  const from = readDay(clean.from, 'from', '00:00:00.000');
  const to = readDay(clean.to, 'to', '23:59:59.999');
  if (from && to && from > to) fail('"from" cannot be after "to"');
  res.locals.query = { search: readSearch(clean), status, from, to, sort, order, ...readPaging(clean) };
  next();
}