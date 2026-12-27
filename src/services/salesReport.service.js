// Sales reports. Read only: everything comes from the invoice snapshots, so old figures never move
// when a product or a gold rate changes. Money is added in whole paisa.
import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { SalesInvoice } from '../models/SalesInvoice.js';
import { pagination, paging } from '../utils/query.js';
import { part } from '../utils/weight.js';

export const EXPORT_LIMIT = 5000;
const ZONE = 'Asia/Dhaka';

const match = (status, { from, to }) => ({ $match: { status, createdAt: { $gte: from, $lte: to } } });
const paisa = (field) => ({ $toLong: { $round: [{ $multiply: [field, 100] }, 0] } });
const taka = (value) => (value ?? 0) / 100;
// Line weight of one metal only. Lines without a metal are gold.
const lineWeight = (silver) => ({ $sum: { $sum: { $map: { input: '$items', in: { $cond: [{ $eq: [{ $eq: ['$$this.metal', 'silver'] }, silver] }, '$$this.weight.points', 0] } } } } });
const METAL = { $ifNull: ['$items.metal', 'gold'] };
const INVOICE_TOTALS = {
  invoices: { $sum: 1 },
  items: { $sum: { $size: '$items' } },
  points: lineWeight(false),
  silverPoints: lineWeight(true),
  amount: { $sum: paisa('$grandTotal') },
};
const LINE_TOTALS = {
  pieces: { $sum: 1 },
  points: { $sum: '$items.weight.points' },
  goldValue: { $sum: paisa('$items.goldValue') },
  amount: { $sum: paisa('$items.total') },
};

// One page of a grouped result (or everything, up to a limit, for export and print).
async function paged(stages, { page, limit, all }, extra = {}) {
  const { current, size } = all ? { current: 1, size: EXPORT_LIMIT } : paging(page, limit, 20);
  const [result] = await SalesInvoice.aggregate([
    ...stages,
    { $facet: { rows: [{ $skip: (current - 1) * size }, { $limit: size }], count: [{ $count: 'n' }], ...extra } },
  ]).allowDiskUse(true);
  const total = result.count[0]?.n ?? 0;
  return { ...result, pagination: pagination(current, size, total), truncated: all && total > size };
}

export async function overview(query) {
  const [[sum], cancelled] = await Promise.all([
    SalesInvoice.aggregate([match('completed', query), { $group: { _id: null, ...INVOICE_TOTALS } }]),
    SalesInvoice.countDocuments({ status: 'cancelled', createdAt: mongoose.trusted({ $gte: query.from, $lte: query.to }) }),
  ]);
  const invoices = sum?.invoices ?? 0;
  return {
    amount: taka(sum?.amount),
    invoices,
    items: sum?.items ?? 0,
    weight: part(sum?.points ?? 0),
    silverWeight: part(sum?.silverPoints ?? 0),
    average: invoices ? taka(Math.round(sum.amount / invoices)) : 0,
    cancelled,
  };
}

async function byPeriod(format, query) {
  const result = await paged([
    match('completed', query),
    { $group: { _id: { $dateToString: { format, date: '$createdAt', timezone: ZONE } }, ...INVOICE_TOTALS } },
    { $sort: { _id: -1 } },
  ], query, { chart: [{ $sort: { _id: 1 } }, { $project: { amount: 1 } }] });
  return {
    data: result.rows.map((r) => ({ period: r._id, invoices: r.invoices, items: r.items, weight: part(r.points), silverWeight: part(r.silverPoints), amount: taka(r.amount) })),
    chart: result.chart.map((r) => ({ period: r._id, amount: taka(r.amount) })),
    pagination: result.pagination,
    truncated: result.truncated,
  };
}
export const daily = (query) => byPeriod('%Y-%m-%d', query);
export const monthly = (query) => byPeriod('%Y-%m', query);

// Invoices do not store the category, so it is read from the product as it is today.
const withCategory = (productId) => [
  { $lookup: { from: Product.collection.name, localField: productId, foreignField: '_id', as: 'found', pipeline: [{ $project: { category: 1 } }] } },
  { $set: { categoryId: { $first: '$found.category' } } },
];
const categoryName = [
  { $lookup: { from: Category.collection.name, localField: 'categoryId', foreignField: '_id', as: 'category', pipeline: [{ $project: { _id: 0, bn: '$nameBn', en: '$nameEn' } }] } },
  { $set: { category: { $first: '$category' } } },
];

export async function products(query) {
  const result = await paged([
    match('completed', query),
    { $sort: { createdAt: 1 } },
    { $unwind: '$items' },
    { $group: { _id: { product: '$items.product', purity: '$items.purity' }, name: { $last: '$items.productName' }, sku: { $last: '$items.sku' }, metal: { $last: METAL }, ...LINE_TOTALS } },
    { $sort: { amount: -1, _id: 1 } },
    ...withCategory('_id.product'),
    ...categoryName,
  ], query);
  return {
    data: result.rows.map((r) => ({ name: r.name, sku: r.sku, category: r.category ?? null, metal: r.metal, purity: r._id.purity, pieces: r.pieces, weight: part(r.points), amount: taka(r.amount) })),
    pagination: result.pagination,
    truncated: result.truncated,
  };
}

export async function categories(query) {
  const result = await paged([
    match('completed', query),
    { $unwind: '$items' },
    { $group: { _id: { product: '$items.product', metal: METAL }, ...LINE_TOTALS } },
    ...withCategory('_id.product'),
    { $group: { _id: { category: '$categoryId', metal: '$_id.metal' }, pieces: { $sum: '$pieces' }, points: { $sum: '$points' }, amount: { $sum: '$amount' } } },
    { $sort: { amount: -1, _id: 1 } },
    { $set: { categoryId: '$_id.category' } },
    ...categoryName,
  ], query);
  return {
    data: result.rows.map((r) => ({ category: r.category ?? null, metal: r._id.metal, pieces: r.pieces, weight: part(r.points), amount: taka(r.amount) })),
    pagination: result.pagination,
    truncated: result.truncated,
  };
}

export async function purities(query) {
  const result = await paged([
    match('completed', query),
    { $unwind: '$items' },
    { $group: { _id: { metal: METAL, purity: '$items.purity' }, ...LINE_TOTALS } },
    { $sort: { '_id.metal': 1, '_id.purity': -1 } },
  ], query);
  return {
    data: result.rows.map((r) => ({ metal: r._id.metal, purity: r._id.purity, pieces: r.pieces, weight: part(r.points), goldValue: taka(r.goldValue), amount: taka(r.amount) })),
    pagination: result.pagination,
    truncated: result.truncated,
  };
}

// The date filter is on the invoice date, the same as every other report.
export async function cancelled(query) {
  const result = await paged([
    match('cancelled', query),
    { $sort: { createdAt: -1, _id: -1 } },
    { $project: { _id: 1, invoiceNo: 1, customer: '$customer.name', createdAt: 1, cancelledAt: 1, reason: '$cancelReason', amount: '$grandTotal' } },
  ], query);
  return { data: result.rows, pagination: result.pagination, truncated: result.truncated };
}
