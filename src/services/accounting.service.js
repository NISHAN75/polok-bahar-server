import mongoose from 'mongoose';
import { AccountEntry } from '../models/AccountEntry.js';
import { Pawn } from '../models/Pawn.js';
import { PawnPayment } from '../models/PawnPayment.js';
import { Purchase } from '../models/Purchase.js';
import { SalesInvoice } from '../models/SalesInvoice.js';
import { balances, ledger, profitAndLoss } from '../utils/accounting.js';
import { AppError } from '../utils/AppError.js';
import { dhakaDate } from '../utils/goldRate.js';
import { toPaisa } from '../utils/pricing.js';
import { ledgerFor, taka, today } from './pawnPayment.service.js';

const at = (doc) => doc.createdAt?.getTime() ?? 0;

// Every movement of money, from all modules. Sales and purchases have no payment record, so they count as cash.
async function collect() {
  const [entries, invoices, purchases, pawns, payments] = await Promise.all([
    AccountEntry.find({ cancelled: false }),
    SalesInvoice.find({ status: 'completed' }).select('invoiceNo grandTotal items.item createdAt'),
    Purchase.find({ status: 'confirmed' }).select('invoiceNo date grandTotal items.item items.total createdAt'),
    Pawn.find({ status: mongoose.trusted({ $ne: 'cancelled' }) }),
    PawnPayment.find().sort({ createdAt: 1 }),
  ]);
  const rows = [];
  const add = (row) => rows.push({ account: 'cash', category: '', note: '', ref: '', ...row });

  for (const e of entries) {
    const amount = toPaisa(e.amount);
    const base = { date: e.date, at: at(e), kind: e.type, category: e.category, note: e.note };
    if (e.type === 'transfer') {
      add({ ...base, account: e.account, amount: -amount });
      add({ ...base, account: e.account === 'cash' ? 'bank' : 'cash', amount });
    } else {
      add({ ...base, account: e.account, amount: e.type === 'expense' ? -amount : amount });
    }
  }

  const costs = new Map(purchases.flatMap((p) => p.items.filter((i) => i.item).map((i) => [String(i.item), toPaisa(i.total ?? 0)])));
  const sales = invoices.map((invoice) => {
    const date = dhakaDate(invoice.createdAt);
    const total = toPaisa(invoice.grandTotal);
    add({ date, at: at(invoice), kind: 'sale', ref: invoice.invoiceNo, amount: total });
    const known = invoice.items.filter((i) => costs.has(String(i.item)));
    return { date, total, cost: known.reduce((t, i) => t + costs.get(String(i.item)), 0), unknownCost: invoice.items.length - known.length };
  });
  for (const p of purchases) add({ date: p.date, at: at(p), kind: 'purchase', ref: p.invoiceNo, amount: -toPaisa(p.grandTotal) });

  const paid = new Map();
  for (const payment of payments) {
    const key = String(payment.pawn);
    if (!paid.has(key)) paid.set(key, []);
    paid.get(key).push(payment);
  }
  for (const pawn of pawns) {
    const book = pawn.book === 2 ? 2 : 1;
    add({ date: pawn.pawnDate, at: at(pawn), kind: 'pawnLoan', book, ref: pawn.ticketNo, amount: -toPaisa(pawn.loanAmount) });
    const own = paid.get(String(pawn._id));
    if (!own) continue;
    const split = new Map(ledgerFor(pawn, own).rows.map((r) => [r.id, r]));
    for (const payment of own) {
      add({ date: payment.date, at: at(payment), kind: 'pawnPayment', book, ref: payment.receiptNo, amount: toPaisa(payment.amount), interest: split.get(String(payment._id))?.interestPaid ?? 0 });
    }
  }
  return { rows, sales };
}

const money = (object, keys) => ({ ...object, ...Object.fromEntries(keys.map((key) => [key, taka(object[key])])) });

export async function getReport({ from, to, account }) {
  const { rows, sales } = await collect();
  const book = ledger(rows, { from, to, account });
  const pl = profitAndLoss(rows, sales, { from, to });
  const categories = (list) => list.map((c) => money(c, ['amount']));
  return {
    balances: money(balances(rows, today()), ['cash', 'bank', 'total']),
    ledger: {
      ...money(book, ['opening', 'closing', 'moneyIn', 'moneyOut']),
      rows: book.rows.map(({ at: _, ...r }) => ({ ...money(r, ['amount', 'balance']), ...(r.interest !== undefined && { interest: taka(r.interest) }) })),
    },
    profitAndLoss: {
      ...money(pl, ['sales', 'goodsCost', 'grossProfit', 'interest1', 'interest2', 'otherIncome', 'expense', 'netProfit']),
      incomeByCategory: categories(pl.incomeByCategory),
      expenseByCategory: categories(pl.expenseByCategory),
    },
  };
}

export const listEntries = ({ from, to, type }) => AccountEntry.find({ type, date: mongoose.trusted({ $gte: from, $lte: to }) })
  .sort({ date: -1, createdAt: -1 }).populate('createdBy', 'name');

export async function createEntry(data, userId) {
  if (data.date > today()) throw new AppError(400, 'The date cannot be in the future');
  return AccountEntry.create({ ...data, createdBy: userId });
}

export async function cancelEntry(id, reason, userId, type) {
  const entry = await AccountEntry.findOneAndUpdate({ _id: id, cancelled: false, ...(type && { type }) }, { cancelled: true, cancelReason: reason, cancelledBy: userId }, { returnDocument: 'after' });
  if (!entry) throw new AppError(404, 'Entry not found or already cancelled');
  return entry;
}
