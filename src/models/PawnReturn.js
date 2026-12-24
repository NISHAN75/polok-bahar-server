import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// One hand-back of gold to the customer. Rows are only added, never edited or deleted. A pawn can have several
// (some items now, the rest later); the pawn becomes "returned" when every item has been handed back.
const returned = new mongoose.Schema({
  itemId: { type: ObjectId, required: true },
  name: { type: String, required: true }, // copied, so the history stays readable
  points: { type: Number, required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  pawn: { type: ObjectId, ref: 'Pawn', required: true, immutable: true, index: true },
  date: { type: String, required: true, immutable: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  items: { type: [returned], required: true, immutable: true, validate: { validator: (v) => v.length >= 1, message: 'Select at least one item' } },
  receivedBy: { type: String, trim: true, maxlength: 120, default: '', immutable: true },
  note: { type: String, trim: true, maxlength: 300, default: '', immutable: true },
  createdBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

export const PawnReturn = mongoose.model('PawnReturn', schema);