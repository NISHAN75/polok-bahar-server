import mongoose from 'mongoose';
import { PURITIES } from '../utils/goldRate.js';
import { checkPurity, metalField } from '../utils/metal.js';
import { MAX_POINTS } from '../utils/weight.js';

const { ObjectId } = mongoose.Schema.Types;
export const ITEM_STATUSES = ['in_stock', 'sold', 'reserved', 'damaged', 'lost', 'cancelled']; // cancelled = its purchase was reversed
const points = (min) => ({ type: Number, required: true, min, max: MAX_POINTS, validate: { validator: Number.isInteger, message: 'Weight must be whole points' } });

// One physical piece of jewellery. Serial numbers restart at 1 for every product.
const schema = new mongoose.Schema({
  product: { type: ObjectId, ref: 'Product', required: true, immutable: true },
  serial: { type: Number, required: true, min: 1, immutable: true },
  metal: metalField({ immutable: true }),
  purity: { type: String, required: true, enum: PURITIES },
  grossPoints: points(1),
  stonePoints: points(0),
  netPoints: points(0),
  barcode: { type: String, trim: true },
  status: { type: String, enum: ITEM_STATUSES, default: 'in_stock' },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ product: 1, serial: 1 }, { unique: true });
schema.index({ product: 1, status: 1 });
schema.index({ barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } });

schema.pre('validate', checkPurity);

// Net gold weight is always calculated here, never accepted from the client.
schema.pre('validate', function setNet() {
  if (this.stonePoints > this.grossPoints) this.invalidate('stonePoints', 'Stone weight cannot exceed gross weight');
  else this.netPoints = this.grossPoints - this.stonePoints;
});

export const ProductItem = mongoose.model('ProductItem', schema);