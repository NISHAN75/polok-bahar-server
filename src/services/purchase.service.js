import mongoose from 'mongoose';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { Purchase, PurchaseCounter } from '../models/Purchase.js';
import { Supplier } from '../models/Supplier.js';
import { AppError } from '../utils/AppError.js';
import { perGram } from '../utils/goldRate.js';
import { puritiesOf } from '../utils/metal.js';
import { normalizeMobile } from '../utils/mobile.js';
import { addMoney, priceItem } from '../utils/pricing.js';
import { pagination, paging, searchPattern } from '../utils/query.js';
import { AVAILABLE } from '../utils/stock.js';
import { part } from '../utils/weight.js';
import { recordMovements } from './inventory.service.js';
import { invoiceYear } from './invoiceCounter.service.js';
import { addItems } from './item.service.js';

async function transaction(work) {
  const session = await mongoose.startSession();
  try { return await session.withTransaction(() => work(session)); } finally { await session.endSession(); }
}

// ---- suppliers
export async function listSuppliers({ search, status, page, limit }) {
  const filter = {};
  if (status === 'active' || status === 'inactive') filter.isActive = status === 'active';
  if (search) filter.$or = ['name', 'mobile', 'company'].map((field) => ({ [field]: searchPattern(search) }));
  // A search made of digits also matches the number however it was typed.
  const number = search && /^[\d০-৯+ ()-]+$/.test(search) && normalizeMobile(search);
  if (number) filter.$or.push({ mobileKey: searchPattern(number) });
  const { current, size } = paging(page, limit, 20);
  const [data, total] = await Promise.all([Supplier.find(filter).sort({ createdAt: -1 }).skip((current - 1) * size).limit(size), Supplier.countDocuments(filter)]);
  return { data, pagination: pagination(current, size, total) };
}
export async function getSupplier(id) {
  const supplier = await Supplier.findById(id);
  if (!supplier) throw new AppError(404, 'Supplier not found');
  return supplier;
}
// The unique index decides, so two simultaneous requests cannot both save the same number.
async function saveSupplierUnique(supplier) {
  try {
    return await supplier.save();
  } catch (error) {
    if (error.code !== 11000) throw error;
    const other = await Supplier.findOne({ mobileKey: supplier.mobileKey }).select('name');
    throw new AppError(409, `A supplier with this mobile number already exists${other ? `: ${other.name}` : ''}`);
  }
}

const withKey = (data) => ({ ...data, ...(data.mobile !== undefined && { mobileKey: normalizeMobile(data.mobile) }) });

export const createSupplier = (data, userId) => saveSupplierUnique(new Supplier({ ...withKey(data), createdBy: userId }));
export async function updateSupplier(id, data) {
  const supplier = await getSupplier(id);
  supplier.set(withKey(data));
  return saveSupplierUnique(supplier);
}

// ---- purchases
// Every total is calculated here from weight, rate and making charge.
async function build({ supplierId, items, ...rest }) {
  const supplier = await Supplier.findById(supplierId);
  if (!supplier?.isActive) throw new AppError(400, 'Choose an active supplier');
  const products = await Product.find({ _id: mongoose.trusted({ $in: items.map((i) => i.productId) }) }).populate('category', 'nameBn nameEn');
  const lines = items.map(({ productId, ...line }) => {
    const product = products.find((p) => String(p._id) === productId);
    if (!product) throw new AppError(404, 'Product not found');
    if (!puritiesOf(product.metal).includes(line.purity)) throw new AppError(400, 'This purity does not exist for this metal');
    const { goldValue, total } = priceItem({ points: line.points, ratePerBhori: line.ratePerBhori, makingCharge: line.makingCharge, otherCharges: 0 });
    return { ...line, metal: product.metal, product: product._id, sku: product.sku, productName: { bn: product.nameBn, en: product.nameEn }, category: { bn: product.category?.nameBn, en: product.category?.nameEn }, ratePerGram: perGram(line.ratePerBhori), goldValue, total };
  });
  const { name, mobile, address, company } = supplier;
  return { ...rest, supplier: supplier._id, supplierInfo: { name, mobile, address, company }, items: lines, grandTotal: addMoney(lines.map((l) => l.total)) };
}

const shape = (doc) => {
  const data = doc.toObject();
  return { ...data, items: data.items.map((l) => ({ ...l, weight: part(l.points), gross: part(l.grossPoints), stone: part(l.stonePoints) })) };
};

export async function getPurchase(id) {
  const doc = await Purchase.findById(id).populate('createdBy confirmedBy cancelledBy', 'name');
  if (!doc) throw new AppError(404, 'Purchase not found');
  return shape(doc);
}
export const createPurchase = async (body, userId) => getPurchase((await Purchase.create({ ...await build(body), createdBy: userId }))._id);
export async function updatePurchase(id, body) {
  const updated = await Purchase.findOneAndUpdate({ _id: id, status: 'draft' }, await build(body), { returnDocument: 'after' });
  if (!updated) throw new AppError(409, 'Only a draft can be edited');
  return getPurchase(id);
}

export async function listPurchases({ search, supplier, status, from, to, page, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (supplier) filter.supplier = new mongoose.Types.ObjectId(supplier);
  if (search) filter.invoiceNo = searchPattern(search);
  if (from || to) filter.date = mongoose.trusted({ ...(from && { $gte: from }), ...(to && { $lte: to }) });
  const { current, size } = paging(page, limit, 20);
  const [data, total, [sum]] = await Promise.all([
    Purchase.find(filter).select('invoiceNo date supplierInfo grandTotal status items.points').sort({ date: -1, createdAt: -1 }).skip((current - 1) * size).limit(size),
    Purchase.countDocuments(filter),
    // The summary counts confirmed purchases only, within the same filters.
    Purchase.aggregate([{ $match: { ...filter, ...(filter.date && { date: { ...filter.date } }), status: status && status !== 'confirmed' ? 'none' : 'confirmed' } },
      { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$grandTotal' }, points: { $sum: { $sum: '$items.points' } },
        silver: { $sum: { $sum: { $map: { input: '$items', in: { $cond: [{ $eq: ['$$this.metal', 'silver'] }, '$$this.points', 0] } } } } } } }]),
  ]);
  return {
    data: data.map((d) => ({ _id: d._id, invoiceNo: d.invoiceNo ?? null, date: d.date, supplier: d.supplierInfo.name, itemCount: d.items.length, grandTotal: d.grandTotal, status: d.status })),
    summary: { count: sum?.count ?? 0, amount: Math.round((sum?.amount ?? 0) * 100) / 100, weight: part((sum?.points ?? 0) - (sum?.silver ?? 0)), silverWeight: part(sum?.silver ?? 0) },
    pagination: pagination(current, size, total),
  };
}

// Stock IN. The status filter lets this happen only once; a failure rolls everything back.
export async function confirmPurchase(id, userId) {
  await transaction(async (session) => {
    const doc = await Purchase.findOneAndUpdate({ _id: id, status: 'draft' }, { status: 'confirmed', confirmedBy: userId, confirmedAt: new Date() }, { returnDocument: 'after', session });
    if (!doc) throw new AppError(409, 'Only a draft can be confirmed');
    const year = invoiceYear();
    const { seq } = await PurchaseCounter.findOneAndUpdate({ _id: year }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
    doc.invoiceNo = `PU-${year}-${String(seq).padStart(6, '0')}`;
    for (const line of doc.items) {
      const product = await Product.findById(line.product).session(session);
      if (!product) throw new AppError(409, `Product ${line.sku} no longer exists`);
      const [item] = await addItems(product, [{ purity: line.purity, grossPoints: line.points, stonePoints: 0 }], userId, session, { purchase: doc._id, note: `Purchased - ${doc.invoiceNo}` });
      line.item = item._id;
    }
    await doc.save({ session });
  });
  return getPurchase(id);
}

// A draft is just marked. A confirmed purchase reverses its stock, only while every piece is still in stock.
export async function cancelPurchase(id, reason, userId) {
  await transaction(async (session) => {
    const doc = await Purchase.findById(id).session(session);
    if (!doc) throw new AppError(404, 'Purchase not found');
    if (doc.status === 'cancelled') throw new AppError(409, 'This purchase is already cancelled');
    if (doc.status === 'confirmed') {
      const ids = doc.items.map((l) => l.item);
      const items = await ProductItem.find({ _id: mongoose.trusted({ $in: ids }), status: AVAILABLE }).session(session);
      if (items.length !== ids.length) throw new AppError(409, 'Some items are already sold or changed, so this purchase cannot be cancelled');
      await ProductItem.updateMany({ _id: mongoose.trusted({ $in: ids }) }, { status: 'cancelled', updatedBy: userId }, { session });
      await recordMovements(items.map((item) => ({ item, type: 'OUT', fromStatus: AVAILABLE, toStatus: 'cancelled', change: -item.netPoints, purchase: doc._id, note: `Purchase cancelled - ${doc.invoiceNo}` })), userId, session);
    }
    doc.set({ status: 'cancelled', cancelReason: reason, cancelledBy: userId, cancelledAt: new Date() });
    await doc.save({ session });
  });
  return getPurchase(id);
}
