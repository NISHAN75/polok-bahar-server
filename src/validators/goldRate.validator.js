import { AppError } from '../utils/AppError.js';
import { dhakaDate, PURITIES, round2 } from '../utils/goldRate.js';

const fail = (message) => { throw new AppError(400, message); };
const realDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

export function validateGoldRate(req, res, next) {
  const { purity, ratePerGram, effectiveDate } = req.body ?? {};
  if (!PURITIES.includes(purity)) fail('Purity must be 24K, 22K, 21K or 18K');
  if (typeof ratePerGram !== 'number' || !(ratePerGram > 0) || ratePerGram > 1000000 || round2(ratePerGram) !== ratePerGram) {
    fail('Rate per gram must be a positive number with at most 2 decimals');
  }
  const nextYear = `${Number(dhakaDate().slice(0, 4)) + 1}${dhakaDate().slice(4)}`;
  if (typeof effectiveDate !== 'string' || !realDate(effectiveDate) || effectiveDate < '2000-01-01' || effectiveDate > nextYear) {
    fail('Enter a valid effective date');
  }
  req.body = { purity, ratePerGram, effectiveDate };
  next();
}