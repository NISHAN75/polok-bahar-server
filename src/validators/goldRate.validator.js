import { AppError } from '../utils/AppError.js';
import { dhakaDate, round2 } from '../utils/goldRate.js';
import { METALS, puritiesOf } from '../utils/metal.js';

const fail = (message) => { throw new AppError(400, message); };
const realDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

export function validateGoldRate(req, res, next) {
  const { metal = 'gold', purity, ratePerGram, effectiveDate } = req.body ?? {};
  if (!METALS.includes(metal)) fail('Metal must be gold or silver');
  if (!puritiesOf(metal).includes(purity)) fail(`Purity must be ${puritiesOf(metal).join(', ')}`);
  if (typeof ratePerGram !== 'number' || !(ratePerGram > 0) || ratePerGram > 1000000 || round2(ratePerGram) !== ratePerGram) {
    fail('Rate per gram must be a positive number with at most 2 decimals');
  }
  const nextYear = `${Number(dhakaDate().slice(0, 4)) + 1}${dhakaDate().slice(4)}`;
  if (typeof effectiveDate !== 'string' || !realDate(effectiveDate) || effectiveDate < '2000-01-01' || effectiveDate > nextYear) {
    fail('Enter a valid effective date');
  }
  req.body = { metal, purity, ratePerGram, effectiveDate };
  next();
}