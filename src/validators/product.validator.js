import { AppError } from '../utils/AppError.js';
import { PURITIES } from '../utils/goldRate.js';
import { METALS } from '../utils/metal.js';

const fail = (message) => { throw new AppError(400, message); };
const texts = { nameBn: 120, nameEn: 120, sku: 40, descriptionBn: 1000, descriptionEn: 1000 };
const numbers = { makingCharge: [0, 1e8, 2], otherCharges: [0, 1e8, 2] };
const required = ['nameBn', 'nameEn', 'sku', 'category', 'purity'];
const isId = (value) => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);

export function validateProductIds(req, res, next) {
  if (!Object.values(req.params).every(isId)) fail('Invalid id');
  next();
}

export const validateProduct = (partial) => (req, res, next) => {
  const body = req.body ?? {};
  const data = {};
  for (const [field, max] of Object.entries(texts)) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string') fail(`${field} must be text`);
    data[field] = body[field].normalize('NFC').trim();
    if (data[field].length > max) fail(`${field} is too long`);
  }
  for (const [field, [min, max, places]] of Object.entries(numbers)) {
    const value = body[field];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !(value >= min && value <= max) || Number(value.toFixed(places)) !== value) {
      fail(`${field} must be a number from ${min} to ${max} with at most ${places} decimals`);
    }
    data[field] = value;
  }
  if (body.category !== undefined) data.category = isId(body.category) ? body.category : fail('Invalid category');
  if (body.metal !== undefined) {
    if (partial) fail('The metal of a product cannot be changed');
    data.metal = METALS.includes(body.metal) ? body.metal : fail('Invalid metal');
  }
  if (body.book !== undefined) {
    if (partial) fail('The product list cannot be changed');
    data.book = [1, 2].includes(body.book) ? body.book : fail('Invalid book');
  }
  if (body.purity !== undefined) data.purity = PURITIES.includes(body.purity) ? body.purity : fail('Invalid purity');
  if (body.isActive !== undefined) data.isActive = typeof body.isActive === 'boolean' ? body.isActive : fail('isActive must be true or false');
  if (!partial) for (const field of required) if (data[field] === undefined) fail(`${field} is required`);
  if ('nameBn' in data && !/[\u0980-\u09FF]/.test(data.nameBn)) fail('A Bengali name is required');
  if ('nameEn' in data && !/[a-z]/i.test(data.nameEn)) fail('An English name is required');
  if ('sku' in data && !/^[A-Za-z0-9_-]{2,40}$/.test(data.sku)) fail('SKU may use letters, numbers, - and _ (2 to 40)');
  if (!Object.keys(data).length) fail('Nothing to update');
  req.body = data;
  next();
};