import mongoose from 'mongoose';
import { AccountEntry } from '../models/AccountEntry.js';
import { Pawn } from '../models/Pawn.js';
import { PawnPayment } from '../models/PawnPayment.js';
import { ProductItem } from '../models/ProductItem.js';
import { Purchase } from '../models/Purchase.js';
import { toPaisa } from '../utils/pricing.js';
import { grams, groupStock, sumMoney } from '../utils/report.js';
import { ledgerFor, taka, today } from './pawnPayment.service.js';

const between = (from, to) => mongoose.trusted({ $gte: from, $lte: to });
const columns = (list) => list.split(' ').map((entry) => {
  const [key, kind = 'text'] = entry.split(':');
  return { key, kind };
});
const total = (key, value, kind = 'money') => ({ key, value, kind });

const weightOf = (lines, silver) => grams(lines.filter((l) => (l.metal === 'silver') === silver).reduce((t, l) => t + l.points, 0));

async function purchases({ from, to }) {
  const list = await Purchase.find({ status: 'confirmed', date: between(from, to) }).sort({ date: 1 });
  const rows = list.map((p) => ({ date: p.date, no: p.invoiceNo, supplier: p.supplierInfo?.name ?? '', pieces: p.items.length, grams: weightOf(p.items, false), silverGrams: weightOf(p.items, true), amount: p.grandTotal }));
  return { columns: columns('date:date no supplier pieces:number grams:number silverGrams:number amount:money'), rows, totals: [total('count', rows.length, 'number'), total('amount', sumMoney(rows, 'amount'))] };
}

async function expenses({ from, to }) {
  const list = await AccountEntry.find({ type: 'expense', cancelled: false, date: between(from, to) }).sort({ date: 1 });
  const rows = list.map((e) => ({ date: e.date, category: e.category, account: e.account, note: e.note, amount: e.amount }));
  return { columns: columns('date:date category account note amount:money'), rows, totals: [total('count', rows.length, 'number'), total('amount', sumMoney(rows, 'amount'))] };
}

// Rows: what every running pawn owes today. Totals also show the money that moved in the chosen dates.
async function pawn({ from, to }) {
  const [pawns, payments] = await Promise.all([
    Pawn.find({ status: mongoose.trusted({ $ne: 'cancelled' }) }).sort({ pawnDate: 1 }),
    PawnPayment.find().sort({ createdAt: 1 }),
  ]);
  const paid = new Map();
  for (const payment of payments) {
    const key = String(payment.pawn);
    paid.set(key, [...(paid.get(key) ?? []), payment]);
  }
  const inRange = (date) => date >= from && date <= to;
  const rows = [];
  let loans = 0;
  let principal = 0;
  let interest = 0;
  for (const p of pawns) {
    if (inRange(p.pawnDate)) loans += toPaisa(p.loanAmount);
    const ledger = ledgerFor(p, paid.get(String(p._id)) ?? []);
    for (const row of ledger.rows) {
      if (!inRange(row.date)) continue;
      principal += row.principalPaid;
      interest += row.interestPaid;
    }
    if (p.status !== 'active') continue;
    const due = ledger.summary;
    rows.push({
      date: p.pawnDate, no: p.ticketNo, book: p.book === 2 ? 2 : 1, customer: p.customer.name, loan: p.loanAmount,
      principalDue: taka(due.principalOutstanding), interestDue: taka(due.unpaidInterest), totalDue: taka(due.totalOutstanding),
    });
  }
  return {
    columns: columns('date:date no book:number customer loan:money principalDue:money interestDue:money totalDue:money'),
    rows,
    totals: [
      total('periodLoans', taka(loans)), total('periodPrincipal', taka(principal)), total('periodInterest', taka(interest)),
      total('count', rows.length, 'number'), total('principalDue', sumMoney(rows, 'principalDue')), total('interestDue', sumMoney(rows, 'interestDue')),
    ],
  };
}

async function stock() {
  const items = await ProductItem.find({ status: 'in_stock' }).populate('product', 'nameEn sku');
  const groups = groupStock(items);
  return {
    columns: columns('product sku metal purity pieces:number grams:number'),
    rows: groups.map(({ points, ...row }) => row),
    totals: [total('pieces', items.length, 'number'), total('grams', grams(groups.filter((g) => g.metal === 'Gold').reduce((t, g) => t + g.points, 0)), 'number'),
      total('silverGrams', grams(groups.filter((g) => g.metal === 'Silver').reduce((t, g) => t + g.points, 0)), 'number')],
  };
}

const REPORTS = { purchases, pawn, stock, expenses };
export const REPORT_TYPES = Object.keys(REPORTS);
export const getReport = async ({ type, from, to }) => ({ asOf: today(), ...await REPORTS[type]({ from, to }) });
