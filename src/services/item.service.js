import mongoose from 'mongoose';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { Purchase } from '../models/Purchase.js';
import { SalesInvoice } from '../models/SalesInvoice.js';
import { AppError } from '../utils/AppError.js';
import { dhakaDate, PURITIES } from '../utils/goldRate.js';
import { byMetal, METALS, puritiesOf } from '../utils/metal.js';
import { priceItem } from '../utils/pricing.js';
import { pagination, paging } from '../utils/query.js';
import { AVAILABLE, statusMovement } from '../utils/stock.js';
import { part } from '../utils/weight.js';
import { getCurrentRates } from './goldRate.service.js';
import { productFilters, recordMovements } from './inventory.service.js';


const PRODUCT_FIELDS = 'nameBn nameEn sku metal purity makingCharge otherCharges images';
const notFound = () => new AppError(404, 'Item not found');
const guard = (promise) => promise.catch((error) => {
  if (error.code === 11000) throw new AppError(409, 'This barcode is already used');
  if (error.name === 'ValidationError') throw new AppError(400, Object.values(error.errors)[0].message);
  throw error;
});

// One table row: serial, product name, SKU, net weight (vori/ana/roti/point) and selling price.
// Prices are never stored: they follow today's rate for the item's own purity.
async function shape(items, fixedProduct) {
  const rates = new Map((await Promise.all(METALS.map(async (metal) => (await getCurrentRates(undefined, metal)).map((r) => [`${metal}:${r.purity}`, r.rate])))).flat());
  return items.map((item) => {
    const product = fixedProduct ?? item.product;
    const rate = rates.get(`${item.metal}:${item.purity}`);
    const price = rate ? priceItem({ points: item.netPoints, ratePerBhori: rate.ratePerBhori, makingCharge: product.makingCharge, otherCharges: product.otherCharges }) : null;
    return {
      _id: item._id,
      productId: product._id,
      serial: item.serial,
      productName: { bn: product.nameBn, en: product.nameEn },
      sku: product.sku,
      image: product.images?.[0]?.url ?? '',
      makingCharge: product.makingCharge,
      otherCharges: product.otherCharges,
      metal: item.metal,
      purity: item.purity,
      status: item.status,
      barcode: item.barcode ?? '',
      net: part(item.netPoints), // { vori, ana, roti, point, points, grams }
      goldValue: price?.goldValue ?? null,
      sellingPrice: price?.total ?? null, // BDT
      rate: rate ? { ratePerBhori: rate.ratePerBhori, ratePerGram: rate.ratePerGram, effectiveDate: rate.effectiveDate, isOld: rate.effectiveDate < dhakaDate() } : null,
      createdAt: item.createdAt,
    };
  });
}

async function transaction(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

// Serial numbers, items and their IN history, inside the caller's transaction.
export async function addItems(product, list, userId, session, movement = {}) {
  if (list.some((item) => item.purity && !puritiesOf(product.metal).includes(item.purity))) throw new AppError(400, 'This purity does not exist for this metal');
  const { lastSerial } = await Product.findOneAndUpdate({ _id: product._id }, { $inc: { lastSerial: list.length } }, { returnDocument: 'after', session });
  const first = lastSerial - list.length + 1;
  const items = await ProductItem.insertMany(list.map((item, i) => ({ ...item, metal: product.metal, purity: item.purity ?? product.purity, product: product._id, serial: first + i, createdBy: userId, updatedBy: userId })), { session });
  await recordMovements(items.map((item) => ({ item, type: 'IN', toStatus: AVAILABLE, change: item.netPoints, ...movement })), userId, session);
  return items;
}

export async function createItems(productId, list, userId) {
  const product = await Product.findById(productId);
  if (!product) throw new AppError(404, 'Product not found');
  // The counter, the items and their history are saved together or not at all.
  const created = await guard(transaction((session) => addItems(product, list, userId, session)));
  return shape(created, product);
}

// Items of one product.
export async function listItems(productId, { status, page, limit }) {
  const product = await Product.findById(productId);
  if (!product) throw new AppError(404, 'Product not found');
  const filter = { product: productId, ...(status && status !== 'all' && { status: String(status) }) };
  const { current, size } = paging(page, limit, 20);
  const [items, total] = await Promise.all([
    ProductItem.find(filter).sort({ serial: 1 }).skip((current - 1) * size).limit(size),
    ProductItem.countDocuments(filter),
  ]);
  return { data: await shape(items, product), pagination: pagination(current, size, total) };
}

// Items of every product: the main table.
export async function listAllItems({ search, status, category, metal, purity, page, limit }) {
  const filter = await productFilters({ search, category }, ['barcode']);
  if (status && status !== 'all') filter.status = String(status);
  if (METALS.includes(metal)) filter.metal = byMetal(metal);
  if (PURITIES.includes(purity)) filter.purity = purity;
  const { current, size } = paging(page, limit, 20);
  const [items, total] = await Promise.all([
    ProductItem.find(filter).sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size).populate('product', PRODUCT_FIELDS),
    ProductItem.countDocuments(filter),
  ]);
  // An item whose product was deleted earlier must not crash the list.
  return { data: await shape(items.filter((item) => item.product)), pagination: pagination(current, size, total) };
}

export async function getItem(id) {
  const item = await ProductItem.findById(id).populate('product', PRODUCT_FIELDS);
  if (!item) throw notFound();
  return (await shape([item]))[0];
}

export async function updateItem(id, data, userId) {
  await guard(transaction(async (session) => {
    const item = await ProductItem.findById(id).session(session);
    if (!item) throw notFound();
    if (item.status !== AVAILABLE) throw new AppError(409, 'Only available items can be edited');
    const before = item.netPoints;
    // The item keeps its own purity, even if the product's purity changed later.
    item.set({ ...data, updatedBy: userId });
    await item.save({ session });
    if (item.netPoints !== before) {
      await recordMovements([{ item, type: 'ADJUST', fromStatus: AVAILABLE, toStatus: AVAILABLE, change: item.netPoints - before, note: 'Weight edited' }], userId, session);
    }
  }));
  return getItem(id);
}

export async function changeStatus(id, { status, note }, userId) {
  await transaction(async (session) => {
    const item = await ProductItem.findById(id).session(session);
    if (!item) throw notFound();
    const from = item.status;
    if (from === status) throw new AppError(409, 'The item already has this status');
    if (from === 'cancelled') throw new AppError(409, 'This item belongs to a cancelled purchase');
    // A piece on a completed invoice leaves "sold" only through cancellation. Setting it back to "sold" stays allowed as a repair.
    if (status !== 'sold') {
      const invoice = await SalesInvoice.findOne({ 'items.item': item._id, status: 'completed' }).select('invoiceNo').session(session);
      if (invoice) throw new AppError(409, `This item is on invoice ${invoice.invoiceNo}. Cancel the sale instead`);
    }
    item.set({ status, updatedBy: userId });
    await item.save({ session });
    await recordMovements([{ item, ...statusMovement(from, status, item.netPoints), fromStatus: from, toStatus: status, note }], userId, session);
  });
  return getItem(id);
}

// For wrong entries only. The history keeps a "removed" record.
export async function deleteItem(id, userId) {
  await transaction(async (session) => {
    const item = await ProductItem.findOneAndDelete({ _id: id, status: AVAILABLE }, { session });
    if (!item) {
      if (await ProductItem.exists({ _id: id }).session(session)) throw new AppError(409, 'Only available items can be deleted');
      throw notFound();
    }
    // Invoices (cancelled ones too) keep pointing at their items. Throwing here rolls the delete back.
    if (await SalesInvoice.exists({ 'items.item': item._id }).session(session)) throw new AppError(409, 'This item appears on a sales invoice and cannot be deleted');
    if (await Purchase.exists({ 'items.item': item._id }).session(session)) throw new AppError(409, 'This item came from a purchase. Cancel the purchase instead');
    await recordMovements([{ item, type: 'OUT', fromStatus: AVAILABLE, change: -item.netPoints, note: 'Removed' }], userId, session);
  });
}