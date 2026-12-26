import { AppError } from './AppError.js';

// Pawn interest rules (confirmed by the shop owner):
//  - the rate is "taka per 100 taka per month" (2 = 2% a month) and is set for each pawn;
//  - interest is charged on the outstanding principal only (simple interest, no interest on interest);
//  - a payment pays the unpaid interest first; what is left reduces the principal.
//
// Two rules, chosen per pawn (Pawn.interestRule):
//  - 'anniversary' (new pawns): a full month for every month counted from the pawn date; a started month counts as full.
//  - 'daily' (pawns made before this rule): per day, one month = 30 days. Kept so that old history never changes.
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

// The pawn date plus n months. A month without that day uses its last day: 31 Jan -> 28/29 Feb -> 31 Mar.
// Always counted from the pawn date, so a short month never moves the later due dates.
export function addMonths(date, months) {
  const [year, month, day] = date.split('-').map(Number);
  const target = month - 1 + months;
  const lastDay = new Date(Date.UTC(year, target + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, target, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

// Corrections of the principal or rate (Pawn.adjustments), in the shape buildLedger needs.
export const adjustmentsOf = (pawn) => (pawn.adjustments ?? []).map((a) => ({
  date: a.date,
  at: new Date(a.createdAt).getTime(),
  principalChange: Math.round(a.newPrincipal * 100) - Math.round(a.oldPrincipal * 100),
  rateBp: a.newRateBp,
}));

// The full story of a pawn's loan, built from its payments. Nothing here is stored: the same payments always give the same
// answer, so editing a payment simply re-runs this and every later split is corrected.
// payments: [{ id, date, amount }]  (amount in paisa). Throws AppError(400) when a payment is not valid.
export function buildLedger({ principal, rateBp, pawnDate, payments = [], adjustments = [], asOf, rule = 'daily' }) {
  let principalLeft = principal;
  let interestDue = 0;
  let rate = rateBp;
  let last = pawnDate; // interest is counted up to here
  let lastPaid = pawnDate;
  let monthNo = 0; // months already passed, also those with nothing left to charge
  const periods = []; // anniversary rule only: one entry per month charged, never two for the same month

  // Interest that becomes due between the last payment and `date`.
  const charge = (date) => {
    if (rule !== 'anniversary') return interestPaisa(principalLeft, rate, daysBetween(last, date));
    let total = 0;
    // Month n starts the day after anniversary n-1, and is charged on the principal owed at that time.
    while (addMonths(pawnDate, monthNo) < date) {
      monthNo += 1;
      if (principalLeft <= 0) continue;
      const interest = interestPaisa(principalLeft, rate, DAYS_PER_MONTH); // exactly one month
      periods.push({ no: monthNo, from: addMonths(pawnDate, monthNo - 1), to: addMonths(pawnDate, monthNo), principal: principalLeft, interest });
      total += interest;
    }
    return total;
  };
  // Payments and corrections in the order they happened. On the same day: the order they were entered.
  const events = [...payments.map((p) => ({ ...p })), ...adjustments.map((a) => ({ ...a, isAdjustment: true }))]
    .map((e, order) => ({ ...e, order }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.at ?? Infinity) - (b.at ?? Infinity) || a.order - b.order));

  const rows = [];
  for (const p of events) {
    if (p.isAdjustment) {
      // Interest up to this day stays on the old values; only what comes later uses the new ones.
      interestDue += charge(p.date);
      last = p.date;
      principalLeft += p.principalChange;
      rate = p.rateBp;
      if (principalLeft < 0) throw new AppError(400, 'This conflicts with a later principal correction');
      continue;
    }
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw new AppError(400, 'Invalid payment amount');
    if (p.date < pawnDate) throw new AppError(400, 'Payment date cannot be before the pawn date');
    const days = daysBetween(lastPaid, p.date);
    const before = periods.length;
    const accrued = charge(p.date);
    const months = periods.length - before;
    const due = interestDue + accrued;
    if (p.amount > due + principalLeft) throw new AppError(400, 'Payment is more than the amount owed');
    const interestPaid = Math.min(p.amount, due);
    const principalPaid = p.amount - interestPaid;
    interestDue = due - interestPaid;
    principalLeft -= principalPaid;
    last = p.date;
    lastPaid = p.date;
    rows.push({ id: p.id, date: p.date, amount: p.amount, days, months, interestAccrued: accrued, interestDueBefore: due, interestPaid, principalPaid, interestDueAfter: interestDue, principalAfter: principalLeft });
  }

  const accruedSince = asOf ? charge(asOf) : 0;
  const unpaidInterest = interestDue + accruedSince;
  return {
    rows,
    periods,
    summary: {
      principalOutstanding: principalLeft,
      unpaidInterest,
      totalOutstanding: principalLeft + unpaidInterest,
      interestPaid: rows.reduce((sum, r) => sum + r.interestPaid, 0),
      principalPaid: rows.reduce((sum, r) => sum + r.principalPaid, 0),
    },
  };
}