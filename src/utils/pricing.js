import { goldValue } from './weight.js';

// The one price formula for the ERP, shared by the stock list and by sales.
// Gold value is weight x rate, rounded once to the paisa (see weight.js); the charges are added after.
export function priceItem({ points, ratePerBhori, makingCharge, otherCharges }) {
  const value = goldValue(points, ratePerBhori);
  return { goldValue: value, makingCharge, otherCharges, total: Math.round((value + makingCharge + otherCharges) * 100) / 100 };
}

// Money is added in whole paisa, so floating point cannot shift a total.
export const toPaisa = (taka) => Math.round(taka * 100);
export const addMoney = (amounts) => amounts.reduce((sum, amount) => sum + toPaisa(amount), 0) / 100;