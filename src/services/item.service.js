import mongoose from 'mongoose';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { AppError } from '../utils/AppError.js';
import { dhakaDate } from '../utils/goldRate.js';
import { goldValue, part } from '../utils/weight.js';
import { getCurrentRates } from './goldRate.service.js';

const PRODUCT_FIELDS = 'nameBn nameEn sku purity makingCharge otherCharges';
const notFound = () => new AppError(404, 'Item not found');
const guard = (promise) => promise.catch((error) => {
  if (error.code === 11000) throw new AppError(409, 'This barcode is already used');
  if (error.name === 'ValidationError') throw new AppError(400, Object.values(error.errors)[0].message);
  throw error;
});

// One table row: serial, product name, SKU, net weight (vori/ana/roti/point) and selling price.
// Prices are never stored: they follow today's rate for the item's own purity.
async function shape(items, fixedProduct) {
  const rates = new Map((await getCurrentRates()).map((r) => [r.purity, r.rate]));
  return items.map((item) => {
    const product = fixedProduct ?? item.product;
    const rate = rates.get(item.purity);
    const value = rate ? goldValue(item.netPoints, rate.ratePerGram) : null;
    return {
      _id: item._id,
      productId: product._id,
      serial: item.serial,
      productName: { bn: product.nameBn, en: product.nameEn },
      sku: product.sku,
      purity: item.purity,
      status: item.status,
      barcode: item.barcode ?? '',
      net: part(item.netPoints), // { vori, ana, roti, point, points, grams }
      goldValue: value,
      sellingPrice: rate ? Math.round((value + product.makingCharge + product.otherCharges) * 100) / 100 : null, // BDT
      rate: rate ? { ratePerGram: rate.ratePerGram, effectiveDate: rate.effectiveDate, isOld: rate.effectiveDate < dhakaDate() } : null,
      createdAt: item.createdAt,
    };
  });
}

const paging = (page, limit, fallback) => ({
  current: Math.min(Math.max(parseInt(page, 10) || 1, 1), 10000),
  size: Math.min(Math.max(parseInt(limit, 10) || fallback, 1), 100),
});
const pagination = (current, size, total) => ({ page: current, limit: size, total, pages: Math.max(Math.ceil(total / size), 1) });

export async function createItems(productId, list, userId) {
  const product = await Product.findById(productId);
  if (!product) throw new AppError(404, 'Product not found');
  const session = await mongoose.startSession();
  let created;
  try {
    // The counter and the items change together, so serial numbers never repeat or skip.
    await session.withTransaction(async () => {
      const { lastSerial } = await Product.findOneAndUpdate({ _id: productId }, { $inc: { lastSerial: list.length } }, { returnDocument: 'after', session });
      const first = lastSerial - list.length + 1;
      created = await ProductItem.insertMany(list.map((item, i) => ({ ...item, purity: item.purity ?? product.purity, product: productId, serial: first + i, createdBy: userId, updatedBy: userId })), { session });
    });
  } catch (error) {
    await guard(Promise.reject(error));
  } finally {
    await session.endSession();
  }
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
export async function listAllItems({ search, status, page, limit }) {
  const filter = status && status !== 'all' ? { status: String(status) } : {};
  if (typeof search === 'string' && search.trim()) {
    const pattern = new RegExp(search.trim().slice(0, 80).normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.product = { $in: await Product.find({ $or: ['nameBn', 'nameEn', 'sku'].map((field) => ({ [field]: pattern })) }).distinct('_id') };
  }
  const { current, size } = paging(page, limit, 20);
  const [items, total] = await Promise.all([
    ProductItem.find(filter).sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size).populate('product', PRODUCT_FIELDS),
    ProductItem.countDocuments(filter),
  ]);
  return { data: await shape(items), pagination: pagination(current, size, total) };
}

export async function getItem(id) {
  const item = await ProductItem.findById(id).populate('product', PRODUCT_FIELDS);
  if (!item) throw notFound();
  return (await shape([item]))[0];
}

export async function updateItem(id, data, userId) {
  
  const item = await ProductItem.findById(id);
  if (!item) throw notFound();
  if (item.status !== 'in_stock') throw new AppError(409, 'Only items in stock can be edited');
  const product = await Product.findById(item.product);
  item.set({ ...data, purity: product.purity, updatedBy: userId });
  await guard(item.save());
  return getItem(id);
}

export async function deleteItem(id) {
  const item = await ProductItem.findOneAndDelete({ _id: id, status: 'in_stock' });
  if (item) return;
  if (await ProductItem.exists({ _id: id })) throw new AppError(409, 'Only items in stock can be deleted');
  throw notFound();
}