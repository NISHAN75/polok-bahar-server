import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
export const MOVEMENT_TYPES = ['IN', 'OUT', 'ADJUST', 'CHANGE'];

// Stock history. "change" is the effect on available weight, in points (+ in, - out).
const schema = new mongoose.Schema({
  product: { type: ObjectId, ref: 'Product', required: true },
  item: { type: ObjectId, ref: 'ProductItem', required: true },
  serial: { type: Number, required: true },
  purity: { type: String, required: true },
  type: { type: String, required: true, enum: MOVEMENT_TYPES },
  fromStatus: { type: String, default: null }, // null = newly added
  toStatus: { type: String, default: null }, // null = removed
  points: { type: Number, required: true },
  change: { type: Number, required: true },
  note: { type: String, trim: true, maxlength: 300, default: '' },
  performedBy: { type: ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

schema.index({ createdAt: -1 });
schema.index({ type: 1, createdAt: -1 });
schema.index({ item: 1 });
schema.index({ product: 1 });

// Append-only: history is never edited or deleted.
const blocked = () => { throw new Error('Stock history cannot be changed or deleted'); };
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteMany', 'findOneAndDelete'], blocked);
schema.pre(['updateOne', 'deleteOne'], { document: true, query: true }, blocked);
schema.pre('save', function onlyNew() { if (!this.isNew) blocked(); });

export const StockMovement = mongoose.model('StockMovement', schema);