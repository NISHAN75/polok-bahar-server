import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const text = (max, required = false) => ({ type: String, trim: true, maxlength: max, required, ...(!required && { default: '' }) });

const schema = new mongoose.Schema({
  name: text(120, true),
  mobile: text(30, true), // as typed, for display
  mobileKey: { type: String, required: true, unique: true }, // normalized, one customer per number
  altMobile: text(30),
  altMobileKey: text(30),
  address: text(300),
  email: text(254),
  type: text(40),
  notes: text(500),
  photo: { type: String, default: '' },
  photoPublicId: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
schema.index({ createdAt: -1 });

export const Customer = mongoose.model('Customer', schema);