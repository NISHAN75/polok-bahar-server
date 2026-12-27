// Read only. Sales and stock figures reuse the report and inventory calculations, so the numbers always agree.
import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Employee } from '../models/Employee.js';
import { GoldRate } from '../models/GoldRate.js';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { SalesInvoice } from '../models/SalesInvoice.js';
import { StockMovement } from '../models/StockMovement.js';
import { dhakaDate } from '../utils/goldRate.js';
import { AVAILABLE } from '../utils/stock.js';
import { part } from '../utils/weight.js';
import { summary } from './inventory.service.js';
import * as reports from './salesReport.service.js';

export const PERIODS = ['today', 'week', 'days30', 'month', 'lastMonth', 'year'];
export const TRENDS = ['7d', '30d', '12m'];

const shift = (day, days) => new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
const monthStart = (day, back = 0) => {
  const [year, month] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 10);
};
// Bangladesh is always UTC+6, so these are the exact edges of its calendar days.
const range = (from, to) => ({ from: new Date(`${from}T00:00:00.000+06:00`), to: new Date(`${to}T23:59:59.999+06:00`) });

export function periodRange(period, today = dhakaDate()) {
  const first = monthStart(today);
  const days = {
    today: [today, today], week: [shift(today, -6), today], days30: [shift(today, -29), today],
    month: [first, today], lastMonth: [monthStart(today, 1), shift(first, -1)], year: [`${today.slice(0, 4)}-01-01`, today],
  }[period];
  return range(...days);
}

const totals = async (period) => {
  const { amount, invoices } = await reports.overview(periodRange(period));
  return { amount, invoices };
};

// Each part is loaded only when the user may see it; what is not allowed is never queried or sent.
export async function overview(can, period) {
  const data = {};
  const jobs = [];
  const add = (allowed, key, load) => allowed && jobs.push(load().then((value) => { data[key] = value; }));
  add(can('sales:view'), 'sales', async () => {
    const [today, month, selected] = await Promise.all([totals('today'), totals('month'), totals(period)]);
    return { today, month, selected };
  });
  add(can('inventory:view'), 'inventory', async () => {
    const [gold, silver] = await Promise.all(['gold', 'silver'].map((metal) => summary(periodRange(period), metal)));
    const pick = ({ available, stockIn, stockOut }) => ({ available, stockIn, stockOut });
    return { ...pick(gold), silver: pick(silver) };
  });
  add(can('products:view'), 'activeProducts', () => Product.countDocuments({ isActive: true }));
  add(can('categories:view'), 'categories', () => Category.countDocuments());
  add(can('employees:view'), 'activeEmployees', () => Employee.countDocuments({ status: 'active' }));
  await Promise.all(jobs);
  return data;
}

// Every day or month of the range appears, with zero where nothing was sold.
export async function salesTrend(trend, today = dhakaDate()) {
  const monthly = trend === '12m';
  const length = { '7d': 7, '30d': 30, '12m': 12 }[trend];
  const periods = Array.from({ length }, (_, i) => (monthly ? monthStart(today, length - 1 - i).slice(0, 7) : shift(today, i - length + 1)));
  const query = { ...range(monthly ? `${periods[0]}-01` : periods[0], today), all: true };
  const { data } = await (monthly ? reports.monthly : reports.daily)(query);
  return periods.map((period) => {
    const found = data.find((row) => row.period === period);
    return { period, amount: found?.amount ?? 0, invoices: found?.invoices ?? 0 };
  });
}

export async function categorySales(period) {
  const { data } = await reports.categories({ ...periodRange(period), all: true });
  return data.map(({ category, metal, pieces, amount }) => ({ category, metal, pieces, amount }));
}

export async function inventorySummary() {
  const statuses = ['damaged', 'lost', 'reserved'];
  const [{ purities }, { purities: silverPurities }, counts, flagged, added] = await Promise.all([
    summary(),
    summary(undefined, 'silver'),
    ProductItem.aggregate([{ $match: { status: { $in: statuses } } }, { $group: { _id: '$status', pieces: { $sum: 1 } } }]),
    ProductItem.find({ status: mongoose.trusted({ $in: statuses }) }).sort({ updatedAt: -1 }).limit(8).populate('product', 'nameBn nameEn sku'),
    ProductItem.find({ status: AVAILABLE }).sort({ createdAt: -1, _id: -1 }).limit(5).populate('product', 'nameBn nameEn sku'),
  ]);
  const item = (row, at) => ({
    _id: row._id, name: { bn: row.product?.nameBn ?? '-', en: row.product?.nameEn ?? '-' },
    sku: row.product?.sku ?? '-', serial: row.serial, metal: row.metal, purity: row.purity, status: row.status, weight: part(row.netPoints), at,
  });
  return {
    purities,
    silverPurities,
    counts: Object.fromEntries(statuses.map((s) => [s, counts.find((c) => c._id === s)?.pieces ?? 0])),
    flagged: flagged.map((row) => item(row, row.updatedAt)),
    added: added.map((row) => item(row, row.createdAt)),
  };
}

const LIMIT = 15;

export async function recentActivities(can) {
  const sales = can('sales:view');
  const [completed, cancelled, moves, rates, employees] = await Promise.all([
    sales ? SalesInvoice.find({ status: 'completed' }).sort({ createdAt: -1 }).limit(LIMIT).select('invoiceNo grandTotal createdAt') : [],
    sales ? SalesInvoice.find({ status: 'cancelled' }).sort({ cancelledAt: -1 }).limit(LIMIT).select('invoiceNo grandTotal cancelledAt') : [],
    can('inventory:view') ? StockMovement.find({ type: mongoose.trusted({ $in: ['IN', 'OUT'] }) }).sort({ createdAt: -1 }).limit(LIMIT).populate('product', 'nameBn nameEn') : [],
    can('goldRate:view') ? GoldRate.find().sort({ createdAt: -1 }).limit(LIMIT) : [],
    can('employees:view') ? Employee.find().sort({ createdAt: -1 }).limit(LIMIT).select('name employeeId createdAt') : [],
  ]);
  return [
    ...completed.map((s) => ({ id: s.id, type: 'sale', at: s.createdAt, ref: s.invoiceNo, amount: s.grandTotal, link: `/sales/${s.id}` })),
    ...cancelled.map((s) => ({ id: `c${s.id}`, type: 'cancel', at: s.cancelledAt, ref: s.invoiceNo, amount: s.grandTotal, link: `/sales/${s.id}` })),
    ...moves.map((m) => ({ id: m.id, type: m.type === 'IN' ? 'stockIn' : 'stockOut', at: m.createdAt, name: { bn: m.product?.nameBn ?? '-', en: m.product?.nameEn ?? '-' }, ref: `#${m.serial} · ${m.purity}`, metal: m.metal, link: '/inventory' })),
    ...rates.map((r) => ({ id: r.id, type: 'rate', at: r.createdAt, ref: r.purity, metal: r.metal, amount: r.ratePerBhori, link: '/gold-rate' })),
    ...employees.map((e) => ({ id: e.id, type: 'employee', at: e.createdAt, ref: `${e.name} (${e.employeeId})`, link: `/employees/${e.id}` })),
  ].sort((a, b) => b.at - a.at).slice(0, LIMIT);
}
