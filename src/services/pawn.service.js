import mongoose from 'mongoose';
import { FOLDERS } from '../config/cloudinary.js';
import { Customer } from '../models/Customer.js';
import { Pawn } from '../models/Pawn.js';
import { AppError } from '../utils/AppError.js';
import { pagination, paging, searchPattern } from '../utils/query.js';
import { releaseImage, uploadImage } from './image.service.js';
import { nextPawnNumbers } from './pawnCounter.service.js';

export async function createPawn({ customerId, ...data }, userId) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const found = await Customer.findById(customerId).session(session);
      if (!found?.isActive) throw new AppError(404, 'Active customer not found');
      const { name, mobile, address, photo, photoPublicId } = found;
      const numbers = await nextPawnNumbers(session, data.book);
      const [pawn] = await Pawn.create([{
        ...data, ...numbers,
        interestRule: 'anniversary',
        customer: { customerId: found._id, name, mobile, address, photo, photoPublicId },
        createdBy: userId,
      }], { session });
      return pawn;
    });
  } finally {
    await session.endSession();
  }
}

export async function listPawns({ search, status, page, limit, book }) {
  // $ne keeps the old pawns, which have no book field, in register 1.
  const filter = { book: book === '2' ? 2 : mongoose.trusted({ $ne: 2 }) };
  if (status) filter.status = status;
  if (search) {
    const pattern = searchPattern(search);
    filter.$or = [{ serialNo: pattern }, { ticketNo: pattern }, { 'customer.name': pattern }, { 'customer.mobile': pattern }];
  }
  const { current, size } = paging(page, limit, 20);
  const [data, total] = await Promise.all([
    Pawn.find(filter).sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size),
    Pawn.countDocuments(filter),
  ]);
  return { data, pagination: pagination(current, size, total) };
}

export async function getPawn(id) {
  const pawn = await Pawn.findById(id).populate('edits.by cancellation.by', 'name');
  if (!pawn) throw new AppError(404, 'Pawn not found');
  return pawn;
}

export async function setItemImage(id, itemId, buffer, userId) {
  const pawn = await getPawn(id);
  if (!pawn.items.id(itemId)) throw new AppError(404, 'Item not found');
  if (pawn.status !== 'active') throw new AppError(409, 'Only an active pawn can be changed');
  const next = await uploadImage(buffer, FOLDERS.pawns);
  let previous;
  try {
    // Returns the document as it was, so the replaced image can be removed.
    previous = await Pawn.findOneAndUpdate(
      { _id: id, status: 'active', 'items._id': itemId },
      { 'items.$.image': next.url, 'items.$.imagePublicId': next.publicId, updatedBy: userId },
      { returnDocument: 'before' },
    );
    if (!previous) throw new AppError(409, 'The pawn changed. Try again.');
  } catch (error) {
    await releaseImage(next.publicId);
    throw error;
  }
  await releaseImage(previous.items.id(itemId).imagePublicId);
  return next.url;
}