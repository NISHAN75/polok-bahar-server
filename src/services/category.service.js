import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { AppError } from '../utils/AppError.js';
import { releaseImage } from './image.service.js';

const notFound = () => new AppError(404, 'Category not found');

function withKeys({ ...data }) {
  if (data.nameBn) data.nameBnKey = data.nameBn.toLowerCase();
  if (data.nameEn) {
    data.nameEnKey = data.nameEn.toLowerCase();
    data.slug = data.nameEnKey.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  return data;
}

// The unique indexes decide duplicates, so simultaneous requests are safe.
const guard = (promise) => promise.catch((error) => {
  if (error.code === 11000) throw new AppError(409, 'A category with this name already exists');
  throw error;
});

export async function list({ search, status, page, limit }) {
  const filter = {};
  if (status === 'active' || status === 'inactive') filter.isActive = status === 'active';
  if (typeof search === 'string' && search.trim()) {
    const pattern = new RegExp(search.trim().slice(0, 80).normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ nameBn: pattern }, { nameEn: pattern }];
  }
  const current = Math.min(Math.max(parseInt(page, 10) || 1, 1), 10000);
  const size = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
  const [data, total] = await Promise.all([
    Category.find(filter).sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size),
    Category.countDocuments(filter),
  ]);
  return { data, pagination: { page: current, limit: size, total, pages: Math.max(Math.ceil(total / size), 1) } };
}

export async function get(id) {
  const category = await Category.findById(id);
  if (!category) throw notFound();
  return category;
}

export const create = (data, userId) => guard(Category.create({ ...withKeys(data), createdBy: userId, updatedBy: userId }));

export async function update(id, data, userId) {
  const category = await guard(Category.findByIdAndUpdate(id, { ...withKeys(data), updatedBy: userId }, { returnDocument: 'after', runValidators: true }));
  if (!category) throw notFound();
  return category;
}

export async function remove(id) {
  await get(id);
  // Product Management must register a "Product" model with a "category" reference.
  const { Product } = mongoose.models;
  if (Product && await Product.exists({ category: id })) {
    throw new AppError(409, 'This category is used by products. Deactivate it instead.');
  }
  const deleted = await Category.findByIdAndDelete(id);
  await releaseImage(deleted?.imagePublicId);
}