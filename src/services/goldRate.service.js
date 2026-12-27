import mongoose from 'mongoose';
import { GoldRate } from '../models/GoldRate.js';
import { dhakaDate, perBhori } from '../utils/goldRate.js';
import { byMetal, metalOf, puritiesOf } from '../utils/metal.js';

const newest = { effectiveDate: -1, createdAt: -1, _id: -1 };

// Integration point for Product and Inventory: the rate in force on a date, or null.
export const getApplicableRate = (purity, date = dhakaDate(), metal = 'gold') =>
  GoldRate.findOne({ metal: byMetal(metal), purity, effectiveDate: mongoose.trusted({ $lte: date }) }).sort(newest).populate('createdBy', 'name');

export async function getCurrentRates(date = dhakaDate(), metal = 'gold') {
  const purities = puritiesOf(metal);
  const rates = await Promise.all(purities.map((purity) => getApplicableRate(purity, date, metal)));
  return purities.map((purity, i) => ({ purity, rate: rates[i] }));
}

export async function history({ metal, purity, page, limit }) {
  const filter = { metal: byMetal(metal), ...(puritiesOf(metal).includes(purity) && { purity }) };
  const current = Math.min(Math.max(parseInt(page, 10) || 1, 1), 10000);
  const size = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
  const [data, total] = await Promise.all([
    GoldRate.find(filter).sort(newest).skip((current - 1) * size).limit(size).populate('createdBy', 'name'),
    GoldRate.countDocuments(filter),
  ]);
  return { data, today: dhakaDate(), pagination: { page: current, limit: size, total, pages: Math.max(Math.ceil(total / size), 1) } };
}

export const create = ({ metal, purity, ratePerGram, effectiveDate }, userId) =>
  GoldRate.create({ metal: metalOf(metal), purity, ratePerGram, effectiveDate, ratePerBhori: perBhori(ratePerGram), createdBy: userId });