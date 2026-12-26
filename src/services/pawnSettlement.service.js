import mongoose from 'mongoose';
import { Pawn } from '../models/Pawn.js';
import { PawnPayment } from '../models/PawnPayment.js';
import { PawnReturn } from '../models/PawnReturn.js';
import { AppError } from '../utils/AppError.js';
import { planReturn, settlementDue } from '../utils/pawnClose.js';
import { adjustmentsOf } from '../utils/pawnInterest.js';
import { toPaisa } from '../utils/pricing.js';
import { ledgerFor, loadPawn, lockPawn, taka, today } from './pawnPayment.service.js';
import { nextReceiptNo } from './pawnReceiptCounter.service.js';

const dueFor = (pawn, payments, date) => settlementDue({
  principal: toPaisa(pawn.loanAmount),
  rateBp: pawn.interestRateBp,
  pawnDate: pawn.pawnDate,
  rule: pawn.interestRule,
  adjustments: adjustmentsOf(pawn),
  payments: payments.map((p) => ({ id: String(p._id), date: p.date, amount: toPaisa(p.amount), at: p.createdAt?.getTime() })),
  date,
});

const requireNotFuture = (date) => {
  if (date > today()) throw new AppError(400, 'The date cannot be in the future');
};

// What it costs to close the loan on a date (today unless given). Nothing is saved.
export async function quoteSettlement(pawnId, date = today()) {
  const pawn = await loadPawn(pawnId);
  if (pawn.status !== 'active') throw new AppError(409, 'This pawn is already settled');
  requireNotFuture(date);
  const due = dueFor(pawn, await PawnPayment.find({ pawn: pawnId }).sort({ createdAt: 1 }), date);
  return { date, principal: taka(due.principal), interest: taka(due.interest), total: taka(due.total) };
}

// Close the loan. The amount is always worked out here from the payments, never taken from the request.
// The remaining balance is recorded as a final payment (so it has a receipt number), then the pawn becomes "settled".
// A pawn can only be settled once: the status check and the status change happen in the same transaction.
export async function settlePawn(pawnId, { date = today(), note }, userId) {
  requireNotFuture(date);
  const session = await mongoose.startSession();
  let paymentId = null;
  try {
    await session.withTransaction(async () => {
      const pawn = await loadPawn(pawnId, session);
      if (pawn.status !== 'active') throw new AppError(409, 'This pawn is already settled');
      await lockPawn(pawnId, session);
      const existing = await PawnPayment.find({ pawn: pawnId }).sort({ createdAt: 1 }).session(session);
      const due = dueFor(pawn, existing, date);

      if (due.total > 0) {
        const final = { _id: 'final', date, amount: taka(due.total) };
        if (ledgerFor(pawn, [...existing, final], date).summary.totalOutstanding !== 0) throw new AppError(500, 'Settlement amount did not balance');
        const receiptNo = await nextReceiptNo(session);
        const [payment] = await PawnPayment.create([{ pawn: pawnId, receiptNo, date, amount: final.amount, note: note || 'Final settlement', createdBy: userId }], { session });
        paymentId = String(payment._id);
      }

      const settled = await Pawn.findOneAndUpdate(
        { _id: pawnId, status: 'active' },
        { $set: { status: 'settled', updatedBy: userId, settlement: { date, principal: taka(due.principal), interest: taka(due.interest), amount: taka(due.total), payment: paymentId, settledBy: userId, settledAt: new Date() } } },
        { session, returnDocument: 'after' },
      );
      if (!settled) throw new AppError(409, 'This pawn is already settled');
    });
  } finally {
    await session.endSession();
  }
  return { settled: true, paymentId };
}

// The items of a pawn with whether each has been handed back, and the history of returns.
export async function listReturns(pawnId) {
  const pawn = await loadPawn(pawnId);
  const returns = await PawnReturn.find({ pawn: pawnId }).populate('createdBy', 'name').sort({ date: 1, createdAt: 1 });
  const returnedIds = new Set(returns.flatMap((r) => r.items.map((i) => String(i.itemId))));
  return {
    status: pawn.status,
    settlement: pawn.settlement ?? null,
    items: pawn.items.map((item) => ({ _id: item._id, name: item.name, description: item.description, points: item.points, returned: returnedIds.has(String(item._id)) })),
    returns: returns.map((r) => ({ _id: r._id, date: r.date, items: r.items, receivedBy: r.receivedBy, note: r.note, createdAt: r.createdAt, createdBy: r.createdBy?.name ?? '' })),
  };
}

// Hand gold back. Only after settlement; an item can be handed back once; when the last one goes the pawn is "returned".
export async function returnGold(pawnId, { date, itemIds, receivedBy, note }, userId) {
  requireNotFuture(date);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const pawn = await loadPawn(pawnId, session);
      if (pawn.status === 'cancelled') throw new AppError(409, 'This pawn is cancelled');
      if (pawn.status === 'active') throw new AppError(409, 'Settle the pawn before returning the gold');
      if (pawn.status === 'returned') throw new AppError(409, 'All the gold has already been returned');
      if (date < pawn.settlement.date) throw new AppError(400, 'Return date cannot be before the settlement date');
      await lockPawn(pawnId, session);

      const earlier = await PawnReturn.find({ pawn: pawnId }).session(session);
      const returnedIds = new Set(earlier.flatMap((r) => r.items.map((i) => String(i.itemId))));
      const { allReturned } = planReturn({ items: pawn.items, returnedIds, requestedIds: itemIds });

      const items = itemIds.map((id) => { const item = pawn.items.id(id); return { itemId: item._id, name: item.name, points: item.points }; });
      await PawnReturn.create([{ pawn: pawnId, date, items, receivedBy: receivedBy || pawn.customer.name, note, createdBy: userId }], { session });
      if (allReturned) await Pawn.updateOne({ _id: pawnId, status: 'settled' }, { $set: { status: 'returned', updatedBy: userId } }, { session });
    });
  } finally {
    await session.endSession();
  }
  return listReturns(pawnId);
}