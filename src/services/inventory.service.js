import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { MOVEMENT_TYPES, StockMovement } from '../models/StockMovement.js';
import { PURITIES } from '../utils/goldRate.js';
import { byMetal, matchMetal, METALS, puritiesOf } from '../utils/metal.js';
import { pagination, paging, searchPattern } from '../utils/query.js';
import { AVAILABLE } from '../utils/stock.js';
import { part } from '../utils/weight.js';

// Must run inside the same transaction as the item change.
export const recordMovements = (entries, userId, session) => StockMovement.insertMany(entries.map(({ item, ...movement }) => ({
  product: item.product,
  item: item._id,
  serial: item.serial,
  metal: item.metal,
  purity: item.purity,
  points: item.netPoints,
  performedBy: userId,
  ...movement,
})), { session });

// Category and text filters, shared by the stock list and the history.
export async function productFilters({ category, search }, extraSearchFields = []) {
  const filter = {};
  if (typeof category === 'string' && mongoose.isValidObjectId(category)) {
    filter.product = mongoose.trusted({ $in: await Product.find({ category }).distinct('_id') });
  }
  if (typeof search === 'string' && search.trim()) {
    const pattern = searchPattern(search);
    const ids = await Product.find({ $or: ['nameBn', 'nameEn', 'sku'].map((field) => ({ [field]: pattern })) }).distinct('_id');
    filter.$or = [{ product: mongoose.trusted({ $in: ids }) }, ...extraSearchFields.map((field) => ({ [field]: pattern }))];
    if (/^\d{1,7}$/.test(search.trim())) filter.$or.push({ serial: Number(search.trim()) });
  }
  return filter;
}

const weigh = (row) => ({ pieces: row?.pieces ?? 0, ...part(Math.abs(row?.points ?? 0)) });
const sum = { pieces: { $sum: 1 }, points: { $sum: '$netPoints' } };

// With a date range, stock IN/OUT count only those days. Available stock is always as of now.
export async function summary(range, metal = 'gold') {
  const [[stock], moves] = await Promise.all([
    ProductItem.aggregate([
      { $match: { status: AVAILABLE, metal: matchMetal(metal) } },
      { $lookup: { from: Product.collection.name, localField: 'product', foreignField: '_id', as: 'design' } },
      { $unwind: '$design' },
      { $facet: {
        total: [{ $group: { _id: null, ...sum } }],
        purity: [{ $group: { _id: '$purity', ...sum } }],
        category: [{ $group: { _id: '$design.category', ...sum } }],
      } },
    ]),
    StockMovement.aggregate([{ $match: { metal: matchMetal(metal), ...(range && { createdAt: { $gte: range.from, $lte: range.to } }) } }, { $group: { _id: '$type', pieces: { $sum: 1 }, points: { $sum: '$change' } } }]),
  ]);
  const move = (type) => moves.find((row) => row._id === type);
  // Every category that has an active product, also when none of its pieces are left (for low stock alerts).
  const tracked = await Category.find({ _id: mongoose.trusted({ $in: await Product.find({ isActive: true, metal: byMetal(metal) }).distinct('category') }) });
  const stockLevels = tracked.map((c) => ({ _id: c._id, nameBn: c.nameBn, nameEn: c.nameEn, pieces: stock.category.find((row) => c._id.equals(row._id))?.pieces ?? 0 }));
  const names = await Category.find({ _id: mongoose.trusted({ $in: stock.category.map((row) => row._id) }) });
  const adjust = move('ADJUST');
  return {
    stockLevels,
    available: weigh(stock.total[0]),
    stockIn: weigh(move('IN')),
    stockOut: weigh(move('OUT')),
    adjustment: { sign: (adjust?.points ?? 0) < 0 ? '-' : '+', ...weigh(adjust) },
    purities: puritiesOf(metal).map((purity) => ({ purity, ...weigh(stock.purity.find((row) => row._id === purity)) })),
    categories: stock.category.map((row) => {
      const category = names.find((c) => c._id.equals(row._id));
      return { _id: row._id, nameBn: category?.nameBn ?? '-', nameEn: category?.nameEn ?? '-', ...weigh(row) };
    }).sort((a, b) => b.points - a.points),
  };
}

// A day in Bangladesh, from a YYYY-MM-DD string.
const day = (value, time) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${time}+06:00`);
  return Number.isNaN(date.getTime()) ? null : date;
};

export async function movements(query) {
  const filter = await productFilters(query);
  if (METALS.includes(query.metal)) filter.metal = byMetal(query.metal);
  if (MOVEMENT_TYPES.includes(query.type)) filter.type = query.type;
  if (PURITIES.includes(query.purity)) filter.purity = query.purity;
  const from = day(query.from, '00:00:00.000');
  const to = day(query.to, '23:59:59.999');
  if (from || to) filter.createdAt = mongoose.trusted({ ...(from && { $gte: from }), ...(to && { $lte: to }) });
  const { current, size } = paging(query.page, query.limit, 10);
  const [rows, total] = await Promise.all([
    StockMovement.find(filter).sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size)
      .populate('product', 'nameBn nameEn sku').populate('performedBy', 'name'),
    StockMovement.countDocuments(filter),
  ]);
  const data = rows.map((row) => ({
    _id: row._id,
    productName: { bn: row.product?.nameBn ?? '-', en: row.product?.nameEn ?? '-' },
    sku: row.product?.sku ?? '-',
    serial: row.serial,
    metal: row.metal,
    purity: row.purity,
    type: row.type,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    net: part(row.points),
    change: { sign: row.change < 0 ? '-' : '+', ...part(Math.abs(row.change)) },
    note: row.note,
    performedBy: row.performedBy?.name ?? '-',
    createdAt: row.createdAt,
  }));
  return { data, pagination: pagination(current, size, total) };
}