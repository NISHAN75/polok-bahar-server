import { AppError } from './AppError.js';

// Pawn interest rules (confirmed by the shop owner):
//  - the rate is "taka per 100 taka per month" (2 = 2% a month) and is set for each pawn;
//  - interest is counted per DAY, on the outstanding principal only (simple interest, no interest on interest);
//  - a payment pays the unpaid interest first; what is left reduces the principal.
// ASSUMPTION to confirm with the shop: one month = 30 days. This is the only place it is set.
export const DAYS_PER_MONTH = 30;

// All money below is in whole paisa (integers). Dates are 'YYYY-MM-DD' (Dhaka calendar date).
const DAY_MS = 86400000;
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

// 2 -> 200 (hundredths of a percent). At most 2 decimals, 0 to 100.
export function rateToBp(rate) {
  const bp = Math.round(rate * 100);
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 100 || Math.abs(rate * 100 - bp) > 1e-6) {
    throw new AppError(400, 'Invalid interest rate');
  }
  return bp;
}

// Interest for a number of days, rounded half-up to the paisa. BigInt keeps big loans exact.
export function interestPaisa(principal, rateBp, days) {
  if (days <= 0 || principal <= 0 || rateBp <= 0) return 0;
  const top = BigInt(principal) * BigInt(rateBp) * BigInt(days);
  const bottom = BigInt(10000 * DAYS_PER_MONTH);
  return Number((2n * top + bottom) / (2n * bottom));
}

// The full story of a pawn's loan, built from its payments. Nothing here is stored: the same payments always give the same
// answer, so editing a payment simply re-runs this and every later split is corrected.
// payments: [{ id, date, amount }]  (amount in paisa). Throws AppError(400) when a payment is not valid.
export function buildLedger({ principal, rateBp, pawnDate, payments = [], asOf }) {
  let principalLeft = principal;
  let interestDue = 0;
  let last = pawnDate;
  const ordered = payments.map((p, order) => ({ ...p, order }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));

  const rows = ordered.map((p) => {
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw new AppError(400, 'Invalid payment amount');
    if (p.date < pawnDate) throw new AppError(400, 'Payment date cannot be before the pawn date');
    const days = daysBetween(last, p.date);
    const accrued = interestPaisa(principalLeft, rateBp, days);
    const due = interestDue + accrued;
    if (p.amount > due + principalLeft) throw new AppError(400, 'Payment is more than the amount owed');
    const interestPaid = Math.min(p.amount, due);
    const principalPaid = p.amount - interestPaid;
    interestDue = due - interestPaid;
    principalLeft -= principalPaid;
    last = p.date;
    return { id: p.id, date: p.date, amount: p.amount, days, interestAccrued: accrued, interestDueBefore: due, interestPaid, principalPaid, interestDueAfter: interestDue, principalAfter: principalLeft };
  });

  const accruedSince = asOf ? interestPaisa(principalLeft, rateBp, daysBetween(last, asOf)) : 0;
  const unpaidInterest = interestDue + accruedSince;
  return {
    rows,
    summary: {
      principalOutstanding: principalLeft,
      unpaidInterest,
      totalOutstanding: principalLeft + unpaidInterest,
      interestPaid: rows.reduce((sum, r) => sum + r.interestPaid, 0),
      principalPaid: rows.reduce((sum, r) => sum + r.principalPaid, 0),
    },
  };
}