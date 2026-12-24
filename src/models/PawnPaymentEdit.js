import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const fixed = (extra = {}) => ({ immutable: true, ...extra });

// Audit history: one row for each field changed in a payment (old value, new value, who, when). Rows are only added.
const schema = new mongoose.Schema({
  payment: { type: ObjectId, ref: 'PawnPayment', required: true, ...fixed({ index: true }) },
  pawn: { type: ObjectId, ref: 'Pawn', required: true, ...fixed() },
  field: { type: String, enum: ['amount', 'date'], required: true, ...fixed() },
  oldValue: { type: String, required: true, ...fixed() }, // amount as taka text ("3000.00"), date as YYYY-MM-DD
  newValue: { type: String, required: true, ...fixed() },
  reason: { type: String, trim: true, maxlength: 300, default: '', ...fixed() },
  editedBy: { type: ObjectId, ref: 'User', required: true, ...fixed() },
}, { timestamps: { createdAt: 'editedAt', updatedAt: false } });

schema.index({ pawn: 1, editedAt: -1 });

export const PawnPaymentEdit = mongoose.model('PawnPaymentEdit', schema);