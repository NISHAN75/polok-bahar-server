import mongoose from 'mongoose';
import { FOLDERS } from '../config/cloudinary.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { Purchase } from '../models/Purchase.js';
import { StockMovement } from '../models/StockMovement.js';
import { AppError } from '../utils/AppError.js';
import { PURITIES } from '../utils/goldRate.js';
import { byMetal, METALS } from '../utils/metal.js';
import { part } from '../utils/weight.js';
import { releaseImage, uploadImage } from './image.service.js';

export const MAX_IMAGES = 5;
const notFound = () => new AppError(404, 'Product not found');
const guard = (promise) => promise.catch((error) => {
  if (error.code === 11000) throw new AppError(409, `This ${Object.keys(error.keyPattern)[0]} is already used`);
  if (error.name === 'ValidationError') throw new AppError(400, Object.values(error.errors)[0].message);
  throw error;
});

async function find(id) {
  const product = await Product.findById(id).populate('category', 'nameBn nameEn isActive');
  if (!product) throw notFound();
  return product;
}
export const get = async (id) => (await find(id)).toObject();

export async function list({ search, status, category, metal, purity, book, page, limit }) {
  const filter = {};
  // Products saved before Products 2 existed have no book: they belong to Products.
  if (book === '1') filter.book = mongoose.trusted({ $ne: 2 });
  if (book === '2') filter.book = 2;
  if (METALS.includes(metal)) filter.metal = byMetal(metal);
  if (status === 'active' || status === 'inactive') filter.isActive = status === 'active';
  if (PURITIES.includes(purity)) filter.purity = purity;
  if (typeof category === 'string' && mongoose.isValidObjectId(category)) filter.category = category;
  if (typeof search === 'string' && search.trim()) {
    const pattern = new RegExp(search.trim().slice(0, 80).normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = ['nameBn', 'nameEn', 'sku'].map((field) => ({ [field]: pattern }));
  }
  const current = Math.min(Math.max(parseInt(page, 10) || 1, 1), 10000);
  const size = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
  const [data, total] = await Promise.all([
    Product.find(filter).sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size).populate('category', 'nameBn nameEn isActive'),
    Product.countDocuments(filter),
  ]);
  // Total net weight of the pieces still in stock, for the table's Net Weight column.
  const totals = new Map((await ProductItem.aggregate([
    { $match: { product: { $in: data.map((product) => product._id) }, status: 'in_stock' } },
    { $group: { _id: '$product', netPoints: { $sum: '$netPoints' }, pieces: { $sum: 1 } } },
  ])).map((row) => [String(row._id), row]));
  const withWeight = (product) => {
    const total = totals.get(String(product._id));
    return { ...product.toObject(), pieces: total?.pieces ?? 0, net: part(total?.netPoints ?? 0) };
  };
  return { data: data.map(withWeight), pagination: { page: current, limit: size, total, pages: Math.max(Math.ceil(total / size), 1) } };
}

async function checkCategory(id) {
  if (!await Category.exists({ _id: id, isActive: true })) throw new AppError(400, 'Choose an existing, active category');
}

export async function create(data, userId) {
  await checkCategory(data.category);
  const product = await guard(Product.create({ makingCharge: 0, otherCharges: 0, ...data, createdBy: userId, updatedBy: userId }));
  return get(product.id);
}

export async function update(id, data, userId) {
  const product = await Product.findById(id);
  if (!product) throw notFound();
  if (data.category && data.category !== String(product.category)) await checkCategory(data.category);
  product.set({ ...data, updatedBy: userId });
  await guard(product.save());
  return get(id);
}

// A product with stock or stock history is deactivated, never deleted.
export async function remove(id) {
  if (await ProductItem.exists({ product: id }) || await StockMovement.exists({ product: id }) || await Purchase.exists({ 'items.product': id })) {
    throw new AppError(409, 'This product has stock history. Deactivate it instead.');
  }
  const product = await Product.findByIdAndDelete(id);
  if (!product) throw notFound();
  await Promise.all(product.images.map((image) => releaseImage(image.publicId)));
}

export async function addImage(id, buffer, userId) {
  if (!await Product.exists({ _id: id })) throw notFound();
  const { url, publicId } = await uploadImage(buffer, FOLDERS.products);
  let result;
  try {
    // The limit is part of the filter, so parallel uploads cannot pass it.
    result = await Product.updateOne(
      { _id: id, [`images.${MAX_IMAGES - 1}`]: mongoose.trusted({ $exists: false }) },
      { $push: { images: { url, publicId } }, updatedBy: userId },
    );
  } catch (error) {
    await releaseImage(publicId);
    throw error;
  }
  if (!result.modifiedCount) {
    await releaseImage(publicId);
    throw new AppError(409, `A product can have at most ${MAX_IMAGES} images`);
  }
  return get(id);
}

// With a buffer the image is replaced, without one it is removed.
export async function changeImage(id, imageId, buffer, userId) {
  const match = { _id: id, 'images._id': imageId };
  if (!await Product.exists(match)) throw new AppError(404, 'Image not found');
  const next = buffer && await uploadImage(buffer, FOLDERS.products);
  let before;
  try {
    before = await Product.findOneAndUpdate(match, next
      ? { 'images.$.url': next.url, 'images.$.publicId': next.publicId, updatedBy: userId }
      : { $pull: { images: { _id: imageId } }, updatedBy: userId }, { returnDocument: 'before' });
    if (!before) throw new AppError(404, 'Image not found');
  } catch (error) {
    await releaseImage(next?.publicId);
    throw error;
  }
  await releaseImage(before.images.id(imageId).publicId);
  return get(id);
}