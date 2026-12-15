import mongoose from 'mongoose';

const text = (max, required = false) => ({ type: String, trim: true, maxlength: max, required, ...(!required && { default: '' }) });
const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true };

const schema = new mongoose.Schema({
  nameBn: text(80, true),
  nameEn: text(80, true),
  // Normalised copies, so case and spacing differences still count as duplicates.
  nameBnKey: { type: String, required: true, unique: true, select: false },
  nameEnKey: { type: String, required: true, unique: true, select: false },
  slug: { type: String, required: true, unique: true },
  descriptionBn: text(500),
  descriptionEn: text(500),
  image: text(500),
  imagePublicId: text(200),
  isActive: { type: Boolean, default: true },
  createdBy: userRef,
  updatedBy: userRef,
}, { timestamps: true });

schema.index({ isActive: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export const Category = mongoose.model('Category', schema);