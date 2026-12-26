import mongoose from 'mongoose';
import { Customer } from '../models/Customer.js';
import { Pawn } from '../models/Pawn.js';
import { PawnPayment } from '../models/PawnPayment.js';
import { PawnPaymentEdit } from '../models/PawnPaymentEdit.js';
import { AppError } from '../utils/AppError.js';
import { dhakaDate } from '../utils/goldRate.js';
import { adjustmentsOf, buildLedger } from '../utils/pawnInterest.js';
import { toPaisa } from '../utils/pricing.js';
import { listPawns } from './pawn.service.js';
import { nextReceiptNo } from './pawnReceiptCounter.service.js';

export const taka = (paisa) => paisa / 100;
const takaText = (value) => value.toFixed(2);
export const today = () => dhakaDate(new Date());
const SPLIT = ['interestAccrued', 'interestDueBefore', 'interestPaid', 'principalPaid', 'interestDueAfter', 'principalAfter'];

// The ledger (how each payment splits into interest and principal) is always worked out from all payments of the pawn.
// "payments" are plain { _id, date, amount } with amount in taka. Throws AppError(400) if any payment is not valid.
export function ledgerFor(pawn, payments, asOf = pawn.settlement?.date ?? today()) {
  return buildLedger({
    principal: toPaisa(pawn.loanAmount),
    rateBp: pawn.interestRateBp,
    pawnDate: pawn.pawnDate,
    asOf,
    rule: pawn.interestRule,
    adjustments: adjustmentsOf(pawn),
    payments: payments.map((p) => ({ id: String(p._id), date: p.date, amount: toPaisa(p.amount), at: p.createdAt?.getTime() })),
  });
}

const splitOf = (row) => ({ days: row.days, months: row.months, ...Object.fromEntries(SPLIT.map((key) => [key, taka(row[key])])) });
const summaryOf = (ledger, asOf) => ({
  asOf,
  principalOutstanding: taka(ledger.summary.principalOutstanding),
  unpaidInterest: taka(ledger.summary.unpaidInterest),
  totalOutstanding: taka(ledger.summary.totalOutstanding),
  interestPaid: taka(ledger.summary.interestPaid),
  principalPaid: taka(ledger.summary.principalPaid),
});
// The rate in force now: the latest correction, else the rate written on the ticket.
export const currentRateBp = (pawn) => pawn.adjustments?.at(-1)?.newRateBp ?? pawn.interestRateBp;
const adjustmentRows = (pawn) => (pawn.adjustments ?? []).map((a) => ({
  _id: a._id, date: a.date, oldPrincipal: a.oldPrincipal, newPrincipal: a.newPrincipal, oldRate: a.oldRateBp / 100, newRate: a.newRateBp / 100,
  reason: a.reason, createdBy: a.createdBy?.name ?? '',
})).reverse();
const pawnInfo = (pawn) => ({
  _id: pawn._id, ticketNo: pawn.ticketNo, serialNo: pawn.serialNo, pawnDate: pawn.pawnDate, status: pawn.status,
  loanAmount: pawn.loanAmount, interestRate: currentRateBp(pawn) / 100, interestRule: pawn.interestRule ?? 'daily', customer: pawn.customer, settlement: pawn.settlement ?? null,
});
const editsOf = (rows) => rows.map((e) => ({
  _id: e._id, payment: String(e.payment), field: e.field, oldValue: e.oldValue, newValue: e.newValue, reason: e.reason,
  editedAt: e.editedAt, editedBy: e.editedBy?.name ?? '',
}));
const present = (payment, row, edits = []) => ({
  _id: payment._id, receiptNo: payment.receiptNo, date: payment.date, amount: payment.amount, note: payment.note,
  createdAt: payment.createdAt, split: splitOf(row), edits,
});

export async function loadPawn(id, session) {
  const query = Pawn.findById(id);
  if (session) query.session(session);
  const pawn = await query;
  if (!pawn) throw new AppError(404, 'Pawn not found');
  return pawn;
}

export const requireActive = (pawn) => {
  if (pawn.status !== 'active') throw new AppError(409, 'Payments can only be changed on an active pawn');
};

// Two people changing the same pawn at once must not both pass the "not more than owed" check.
// Writing to the pawn inside the transaction makes the second one wait and retry.
export const lockPawn = (id, session) => Pawn.updateOne({ _id: id }, { $inc: { __v: 1 } }, { session });

// The pawn keeps the mobile number as it was on the ticket day. Messages must go to the customer's number as it is now,
// so that correcting a number on the customer page also works for older pawns.
async function currentMobiles(pawns) {
  const found = await Customer.find({ _id: mongoose.trusted({ $in: pawns.map((p) => p.customer.customerId) }) }).select('mobile');
  const byId = new Map(found.map((c) => [String(c._id), c.mobile]));
  return (pawn) => byId.get(String(pawn.customer.customerId)) ?? pawn.customer.mobile;
}

// Balance and payments of many active pawns at once, for the monthly WhatsApp statements. Read only.
export async function listStatements({ search, page, limit, book }) {
  const { data: pawns, pagination } = await listPawns({ search, page, limit, book, status: 'active' });
  const [payments, mobileOf] = await Promise.all([
    PawnPayment.find({ pawn: mongoose.trusted({ $in: pawns.map((p) => p._id) }) }).sort({ createdAt: 1 }),
    currentMobiles(pawns),
  ]);
  const data = pawns.map((pawn) => {
    const own = payments.filter((p) => p.pawn.equals(pawn._id));
    const ledger = ledgerFor(pawn, own);
    const byId = new Map(own.map((p) => [String(p._id), p]));
    return {
      pawn: {
        _id: pawn._id, ticketNo: pawn.ticketNo, status: pawn.status, loanAmount: pawn.loanAmount, interestRate: currentRateBp(pawn) / 100,
        customer: { name: pawn.customer.name }, contactMobile: mobileOf(pawn),
      },
      summary: summaryOf(ledger, today()),
      payments: ledger.rows.map((row) => present(byId.get(row.id), row)),
    };
  });
  return { data, pagination };
}

// Everything about a pawn's money: balance now, and every payment with its interest/principal split and edit history.
export async function getLedger(pawnId) {
  const pawn = await loadPawn(pawnId);
  const payments = await PawnPayment.find({ pawn: pawnId }).sort({ createdAt: 1 });
  const edits = await PawnPaymentEdit.find({ pawn: pawnId }).populate('editedBy', 'name').sort({ editedAt: -1 });
  const ledger = ledgerFor(pawn, payments);
  const byId = new Map(payments.map((p) => [String(p._id), p]));
  const editRows = editsOf(edits);
  const mobileOf = await currentMobiles([pawn]);
  await pawn.populate('adjustments.createdBy', 'name');
  return {
    pawn: { ...pawnInfo(pawn), contactMobile: mobileOf(pawn) },
    summary: summaryOf(ledger, pawn.settlement?.date ?? today()),
    adjustments: adjustmentRows(pawn),
    periods: ledger.periods.map((p) => ({ ...p, principal: taka(p.principal), interest: taka(p.interest) })),
    payments: ledger.rows.map((row) => present(byId.get(row.id), row, editRows.filter((e) => e.payment === row.id))),
  };
}

// One payment, with what a printed receipt needs.
export async function getPayment(pawnId, paymentId) {
  const ledger = await getLedger(pawnId);
  const payment = ledger.payments.find((p) => String(p._id) === paymentId);
  if (!payment) throw new AppError(404, 'Payment not found');
  return { pawn: ledger.pawn, payment };
}

export async function addPayment(pawnId, { date, amount, note }, userId) {
  if (date > today()) throw new AppError(400, 'Payment date cannot be in the future');
  const session = await mongoose.startSession();
  let paymentId;
  try {
    await session.withTransaction(async () => {
      const pawn = await loadPawn(pawnId, session);
      requireActive(pawn);
      await lockPawn(pawnId, session);
      const existing = await PawnPayment.find({ pawn: pawnId }).sort({ createdAt: 1 }).session(session);
      ledgerFor(pawn, [...existing, { _id: 'new', date, amount }]); // throws if the payment is not valid
      const receiptNo = await nextReceiptNo(session);
      const [payment] = await PawnPayment.create([{ pawn: pawnId, receiptNo, date, amount, note, createdBy: userId }], { session });
      paymentId = String(payment._id);
    });
  } finally {
    await session.endSession();
  }
  return getPayment(pawnId, paymentId);
}

// Correct the amount and/or date of a payment. The old and new values are written to the audit history, and the
// whole pawn is checked again, so a correction can never leave a later payment invalid.
export async function editPayment(pawnId, paymentId, { amount, date, reason }, userId) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const pawn = await loadPawn(pawnId, session);
      requireActive(pawn);
      const payment = await PawnPayment.findOne({ _id: paymentId, pawn: pawnId }).session(session);
      if (!payment) throw new AppError(404, 'Payment not found');
      await lockPawn(pawnId, session);

      const changes = [];
      if (amount !== undefined && toPaisa(amount) !== toPaisa(payment.amount)) changes.push({ field: 'amount', oldValue: takaText(payment.amount), newValue: takaText(amount) });
      if (date !== undefined && date !== payment.date) changes.push({ field: 'date', oldValue: payment.date, newValue: date });
      if (!changes.length) throw new AppError(400, 'Nothing to change');
      const next = { amount: amount ?? payment.amount, date: date ?? payment.date };
      if (next.date > today()) throw new AppError(400, 'Payment date cannot be in the future');

      const all = await PawnPayment.find({ pawn: pawnId }).sort({ createdAt: 1 }).session(session);
      ledgerFor(pawn, all.map((p) => (p._id.equals(payment._id) ? { _id: p._id, createdAt: p.createdAt, ...next } : p))); // throws if it breaks the loan

      await PawnPaymentEdit.create(changes.map((c) => ({ ...c, payment: payment._id, pawn: pawnId, reason, editedBy: userId })), { session, ordered: true });
      payment.set({ ...next, updatedBy: userId });
      await payment.save({ session });
    });
  } finally {
    await session.endSession();
  }
  return getPayment(pawnId, paymentId);
}