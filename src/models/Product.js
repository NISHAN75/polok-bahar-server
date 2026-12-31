import mongoose from 'mongoose';
import { PURITIES } from '../utils/goldRate.js';
import { checkPurity, metalField } from '../utils/metal.js';

const { ObjectId } = mongoose.Schema.Types;
const text = (max, required = false) => ({ type: String, trim: true, maxlength: max, required, ...(!required && { default: '' }) });
const amount = (min, max) => ({ type: Number, required: true, min, max });

// The catalogue design. Weights belong to the individual items, not here.
const schema = new mongoose.Schema({
  nameBn: text(120, true),
  nameEn: text(120, true),
  sku: { type: String, required: true, unique: true, uppercase: true, trim: true },
  category: { type: ObjectId, ref: 'Category', required: true, index: true },
  descriptionBn: text(1000),
  descriptionEn: text(1000),
  metal: metalField({ immutable: true }),
  purity: { type: String, required: true, enum: PURITIES },
  // Which product menu lists it: Products (1) or Products 2 (2). Stock and sales include both.
  book: { type: Number, enum: [1, 2], default: 1, immutable: true },
  makingCharge: amount(0, 100000000),
  otherCharges: amount(0, 100000000),
  // Set only by the system, to hand out serial numbers. It is not a quantity.
  lastSerial: { type: Number, default: 0, min: 0 },
  images: [{ url: { type: String, required: true }, publicId: { type: String, required: true } }],
  isActive: { type: Boolean, default: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.pre('validate', checkPurity);
schema.index({ 'images.publicId': 1 });
schema.index({ createdAt: -1 });

export const Product = mongoose.model('Product', schema);