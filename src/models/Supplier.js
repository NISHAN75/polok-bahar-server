import mongoose from 'mongoose';

const text = (max, required = false) => ({ type: String, trim: true, maxlength: max, required, ...(!required && { default: '' }) });
const schema = new mongoose.Schema({
  name: text(120, true), mobile: text(30, true), address: text(300, true),
  email: text(254), company: text(120), notes: text(500),
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
schema.index({ createdAt: -1 });

export const Supplier = mongoose.model('Supplier', schema);
