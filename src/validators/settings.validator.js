import { AppError } from '../utils/AppError.js';
import { isMobile } from '../utils/mobile.js';

const fail = (message) => { throw new AppError(400, message); };

const text = (max, { required = false, test, lines = false } = {}) => (value, key) => {
  if (typeof value !== 'string') fail(`${key} must be text`);
  const clean = value.normalize('NFC').trim();
  if (clean.length > max) fail(`${key} is too long`);
  if (required && !clean) fail(`${key} is required`);
  if (!lines && clean.includes('\n')) fail(`${key} must be one line`);
  if (clean && test && !test(clean)) fail(`Invalid ${key}`);
  return clean;
};
const bool = (value, key) => (typeof value === 'boolean' ? value : fail(`${key} must be true or false`));
const oneOf = (...list) => (value, key) => (list.includes(value) ? value : fail(`Invalid ${key}`));
const whole = (min, max) => (value, key) => (Number.isInteger(value) && value >= min && value <= max ? value : fail(`${key} must be a whole number from ${min} to ${max}`));

// The whitelist: nothing outside it can be written.
const RULES = {
  general: {
    shopNameEn: text(120, { required: true }), shopNameBn: text(120, { required: true }),
    address: text(300, { lines: true }), mobile: text(30, { test: isMobile }),
    email: text(254, { test: (v) => /^\S+@\S+\.\S+$/.test(v) }),
    website: text(200, { test: (v) => /^https?:\/\/[^\s]+\.[^\s]+$/.test(v) }),
    description: text(500, { lines: true }),
  },
  invoice: {
    prefix: text(6, { required: true, test: (v) => /^[A-Z0-9]+$/.test(v) }),
    yearStyle: oneOf('long', 'short'), digits: whole(4, 8),
    footerEn: text(300, { lines: true }), footerBn: text(300, { lines: true }),
    showLogo: bool, showAddress: bool, showPhone: bool, showCustomer: bool,
    paperSize: oneOf('a4', 'thermal'),
  },
  regional: { defaultLanguage: oneOf('en', 'bn'), dateFormat: oneOf('DD/MM/YYYY', 'DD-MM-YYYY', 'YYYY-MM-DD') },
  display: { showGrams: bool },
  inventory: { lowStockEnabled: bool, lowStockThreshold: whole(0, 10000), showBreakdown: bool },
};

export const validateSettings = (section) => (req, res, next) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) fail('Nothing to update');
  req.body = Object.fromEntries(Object.entries(body).map(([key, value]) => {
    if (!Object.hasOwn(RULES[section], key)) fail(`Unexpected field: ${key.slice(0, 40)}`);
    return [key, RULES[section][key](value, key)];
  }));
  next();
};
export const SECTION_NAMES = Object.keys(RULES);
