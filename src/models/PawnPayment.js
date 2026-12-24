import mongoose from 'mongoose';
import { toPaisa } from '../utils/pricing.js';

const { ObjectId } = mongoose.Schema.Types;

// One payment received from a customer. A payment is never deleted: a mistake is corrected by editing the amount or the
// date, and every edit is written to PawnPaymentEdit. How a payment splits into interest and principal is not stored;
// it is worked out from all the payments of the pawn (see utils/pawnInterest.js).
const schema = new mongoose.Schema({
  pawn: { type: ObjectId, ref: 'Pawn', required: true, immutable: true, index: true },
  receiptNo: { type: String, required: true, unique: true, immutable: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  amount: { type: Number, required: true, min: 0.01, max: 100000000000, validate: { validator: (v) => Math.abs(v * 100 - toPaisa(v)) < 1e-6, message: 'Amount must be in whole paisa' } },
  note: { type: String, trim: true, maxlength: 300, default: '' },
  createdBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });

schema.index({ pawn: 1, date: 1, createdAt: 1 });

export const PawnPayment = mongoose.model('PawnPayment', schema);