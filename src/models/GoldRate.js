import mongoose from 'mongoose';
import { PURITIES } from '../utils/goldRate.js';
import { checkPurity, metalField } from '../utils/metal.js';

const fixed = (type, extra = {}) => ({ type, required: true, immutable: true, ...extra });

const schema = new mongoose.Schema({
  metal: metalField({ immutable: true }),
  purity: fixed(String, { enum: PURITIES }),
  ratePerGram: fixed(Number, { min: 0.01 }),
  ratePerBhori: fixed(Number),
  effectiveDate: fixed(String, { match: /^\d{4}-\d{2}-\d{2}$/ }),
  createdBy: fixed(mongoose.Schema.Types.ObjectId, { ref: 'User' }),
}, { timestamps: { createdAt: true, updatedAt: false } });

schema.index({ purity: 1, effectiveDate: -1, createdAt: -1 });

schema.pre('validate', checkPurity);

// Rate history is append-only: a correction is a new record.
const blocked = () => { throw new Error('Gold rate history cannot be changed or deleted'); };
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteMany', 'findOneAndDelete'], blocked);
schema.pre(['updateOne', 'deleteOne'], { document: true, query: true }, blocked);

export const GoldRate = mongoose.model('GoldRate', schema);