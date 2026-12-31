import mongoose from 'mongoose';
import { metalField } from '../utils/metal.js';
import { InvoiceCounter } from './InvoiceCounter.js';

const { ObjectId } = mongoose.Schema.Types;
export const PURCHASE_STATUSES = ['draft', 'confirmed', 'cancelled'];
// Same shape as the sales counter, kept in its own collection.
export const PurchaseCounter = mongoose.model('PurchaseCounter', InvoiceCounter.schema);

const line = new mongoose.Schema({
  product: { type: ObjectId, ref: 'Product', required: true },
  productName: { bn: String, en: String }, sku: String, category: { bn: String, en: String },
  description: String, purity: String, metal: metalField(),
  points: { type: Number, required: true }, // gold weight that goes to stock
  grossPoints: Number, stonePoints: Number, // information only; stone is never subtracted
  ratePerBhori: Number, ratePerGram: Number, goldValue: Number, makingCharge: Number, total: Number,
  item: { type: ObjectId, ref: 'ProductItem' }, // set on confirmation
}, { _id: false });

const schema = new mongoose.Schema({
  invoiceNo: String, // assigned on confirmation, so drafts leave no gaps
  date: { type: String, required: true },
  supplier: { type: ObjectId, ref: 'Supplier', required: true },
  supplierInfo: { name: String, mobile: String, address: String, company: String },
  reference: String, notes: String,
  items: [line],
  grandTotal: { type: Number, required: true },
  status: { type: String, enum: PURCHASE_STATUSES, default: 'draft' },
  cancelReason: String, cancelledAt: Date, confirmedAt: Date,
  createdBy: { type: ObjectId, ref: 'User', required: true },
  confirmedBy: { type: ObjectId, ref: 'User' }, cancelledBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
schema.index({ invoiceNo: 1 }, { unique: true, partialFilterExpression: { invoiceNo: { $type: 'string' } } });
schema.index({ date: -1, createdAt: -1 });
schema.index({ supplier: 1 });
schema.index({ 'items.item': 1 });
schema.index({ 'items.product': 1 });

export const Purchase = mongoose.model('Purchase', schema);
