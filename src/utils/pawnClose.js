import { AppError } from './AppError.js';
import { buildLedger } from './pawnInterest.js';

// What the customer must pay on `date` to close the loan: the unpaid interest plus the remaining principal. Paisa.
// A settlement cannot be dated before the pawn or before the last payment (interest is counted from the last payment).
export function settlementDue({ principal, rateBp, pawnDate, payments, adjustments = [], date, rule }) {
  const last = [...payments, ...adjustments].reduce((latest, p) => (p.date > latest ? p.date : latest), pawnDate);
  if (date < last) throw new AppError(400, 'Settlement date cannot be before the pawn date or the last payment');
  const { summary } = buildLedger({ principal, rateBp, pawnDate, payments, adjustments, asOf: date, rule });
  return { principal: summary.principalOutstanding, interest: summary.unpaidInterest, total: summary.totalOutstanding };
}

// Checks a gold return: only items of this pawn, none twice, none already returned.
// Returns { allReturned } = true when this return hands back the last items.
export function planReturn({ items, returnedIds, requestedIds }) {
  if (!requestedIds.length) throw new AppError(400, 'Select the items to return');
  if (new Set(requestedIds).size !== requestedIds.length) throw new AppError(400, 'An item is listed twice');
  const known = new Set(items.map((item) => String(item._id)));
  if (requestedIds.some((id) => !known.has(id))) throw new AppError(400, 'Item does not belong to this pawn');
  if (requestedIds.some((id) => returnedIds.has(id))) throw new AppError(409, 'An item has already been returned');
  return { allReturned: items.every((item) => returnedIds.has(String(item._id)) || requestedIds.includes(String(item._id))) };
}