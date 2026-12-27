import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
export const ENTRY_TYPES = ['opening', 'income', 'expense', 'transfer'];
export const ACCOUNTS = ['cash', 'bank'];

// Only money typed by hand is stored here. Sales, purchases and pawn money are read from their own records,
// so nothing is saved twice. A wrong entry is cancelled, never deleted.
const schema = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  type: { type: String, enum: ENTRY_TYPES, required: true, immutable: true },
  account: { type: String, enum: ACCOUNTS, required: true }, // for a transfer: where the money comes from
  category: { type: String, trim: true, maxlength: 60, default: '' },
  amount: { type: Number, required: true, min: 0.01, max: 100000000000 },
  note: { type: String, trim: true, maxlength: 300, default: '' },
  cancelled: { type: Boolean, default: false },
  cancelReason: { type: String, trim: true, maxlength: 300, default: '' },
  cancelledBy: { type: ObjectId, ref: 'User' },
  createdBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
}, { timestamps: true });
schema.index({ date: 1, createdAt: 1 });

export const AccountEntry = mongoose.model('AccountEntry', schema);
