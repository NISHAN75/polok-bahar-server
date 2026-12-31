import { AppError } from '../utils/AppError.js';
import { dhakaDate, round2 } from '../utils/goldRate.js';
import { METALS, puritiesOf } from '../utils/metal.js';

const fail = (message) => { throw new AppError(400, message); };
const realDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

export function validateGoldRate(req, res, next) {
  const { metal = 'gold', purity, ratePerBhori, effectiveDate } = req.body ?? {};
  if (!METALS.includes(metal)) fail('Metal must be gold or silver');
  if (!puritiesOf(metal).includes(purity)) fail(`Purity must be ${puritiesOf(metal).join(', ')}`);
  if (typeof ratePerBhori !== 'number' || !(ratePerBhori >= 1) || ratePerBhori > 12000000 || round2(ratePerBhori) !== ratePerBhori) {
    fail('Rate per bhori must be at least 1, with at most 2 decimals');
  }
  const nextYear = `${Number(dhakaDate().slice(0, 4)) + 1}${dhakaDate().slice(4)}`;
  if (typeof effectiveDate !== 'string' || !realDate(effectiveDate) || effectiveDate < '2000-01-01' || effectiveDate > nextYear) {
    fail('Enter a valid effective date');
  }
  req.body = { metal, purity, ratePerBhori, effectiveDate };
  next();
}