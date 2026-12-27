// Gold and silver share the weight system but never a rate, a stock total or a report total.
// Records saved before silver existed have no "metal" field: they are gold.
import mongoose from 'mongoose';
import { PURITIES } from './goldRate.js';

export const METALS = ['gold', 'silver'];
export const SILVER_PURITIES = ['22K', '21K', '18K'];
export const puritiesOf = (metal) => (metal === 'silver' ? SILVER_PURITIES : PURITIES);
export const metalOf = (value) => (value === 'silver' ? 'silver' : 'gold');

export const metalField = (extra = {}) => ({ type: String, enum: METALS, default: 'gold', ...extra });

// For find() filters (sanitizeFilter is on) and for aggregation $match stages.
export const byMetal = (metal) => (metal === 'silver' ? 'silver' : mongoose.trusted({ $ne: 'silver' }));
export const matchMetal = (metal) => (metal === 'silver' ? 'silver' : { $ne: 'silver' });

// Refuses a purity the metal does not have (silver has no 24K).
export function checkPurity() {
  if (this.purity && !puritiesOf(this.metal).includes(this.purity)) this.invalidate('purity', `Silver purity must be ${SILVER_PURITIES.join(', ')}`);
}
