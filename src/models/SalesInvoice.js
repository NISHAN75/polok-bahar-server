import mongoose from 'mongoose';
import { PURITIES } from '../utils/goldRate.js';
import { metalField } from '../utils/metal.js';
import { addMoney, toPaisa } from '../utils/pricing.js';
import { MAX_POINTS, part } from '../utils/weight.js';

const { ObjectId } = mongoose.Schema.Types;
export const INVOICE_STATUSES = ['completed', 'cancelled'];
export const MAX_INVOICE_ITEMS = 50;
const MAX_MONEY = 100000000000;

// Everything below is a snapshot taken at the moment of sale. It is immutable: a later change to the
// product, the item or the gold rate must never alter an issued invoice. Only the cancellation fields change.
const text = (max, extra = {}) => ({ type: String, trim: true, maxlength: max, required: true, immutable: true, ...extra });
const money = { type: Number, required: true, immutable: true, min: 0, max: MAX_MONEY, validate: { validator: (v) => Number.isFinite(v) && Math.abs(v * 100 - toPaisa(v)) < 1e-6, message: 'Amount must be in whole paisa' } };
const points = (min) => ({ type: Number, required: true, immutable: true, min, max: MAX_POINTS, validate: { validator: Number.isInteger, message: 'Weight must be whole points' } });

// Billed weight. "points" is the canonical value; the vori/ana/roti/point split and the grams are
// always derived from it in the hook below, never accepted as given.
const weight = new mongoose.Schema({
  points: points(0),
  vori: { type: Number, immutable: true },
  ana: { type: Number, immutable: true },
  roti: { type: Number, immutable: true },
  point: { type: Number, immutable: true },
  grams: { type: String, immutable: true }, // exact decimal text, secondary reference only
}, { _id: false });

const rate = new mongoose.Schema({
  rateId: { type: ObjectId, ref: 'GoldRate', required: true, immutable: true },
  ratePerGram: { type: Number, required: true, immutable: true, min: 0.01 },
  ratePerBhori: { type: Number, required: true, immutable: true },
  effectiveDate: { type: String, required: true, immutable: true, match: /^\d{4}-\d{2}-\d{2}$/ },
}, { _id: false });

const line = new mongoose.Schema({
  item: { type: ObjectId, ref: 'ProductItem', required: true, immutable: true },
  product: { type: ObjectId, ref: 'Product', required: true, immutable: true },
  productName: { bn: text(120), en: text(120) },
  sku: text(60),
  serial: { type: Number, required: true, immutable: true, min: 1 },
  metal: metalField({ immutable: true }),
  purity: { type: String, required: true, immutable: true, enum: PURITIES },
  grossPoints: points(1),
  stonePoints: points(0), // shown for information only; it is not subtracted by the sales layer
  weight: { type: weight, required: true },
  rate: { type: rate, required: true },
  goldValue: money,
  makingCharge: money,
  otherCharges: money,
  total: money,
});

const customer = new mongoose.Schema({
  customerId: { type: ObjectId, ref: 'Customer', immutable: true }, // only when a saved customer was chosen
  name: { type: String, trim: true, maxlength: 120, default: '', immutable: true },
  phone: { type: String, trim: true, maxlength: 30, default: '', immutable: true },
  address: { type: String, trim: true, maxlength: 300, default: '', immutable: true },
}, { _id: false });

const cancelled = function isCancelled() { return this.status === 'cancelled'; };

const schema = new mongoose.Schema({
  invoiceNo: { type: String, required: true, immutable: true, unique: true, match: /^[A-Z0-9]{1,6}-(\d{2}|\d{4})-\d{4,}$/ },
  customer: { type: customer, default: () => ({}) },
  isWalkIn: { type: Boolean, immutable: true }, // derived: no customer name and no phone
  items: { type: [line], immutable: true, validate: { validator: (v) => v.length >= 1 && v.length <= MAX_INVOICE_ITEMS, message: `An invoice needs 1 to ${MAX_INVOICE_ITEMS} items` } },
  subtotal: money, // derived from the items
  grandTotal: money, // equals the subtotal: there is no tax, discount or payment on an invoice
  status: { type: String, enum: INVOICE_STATUSES, default: 'completed', index: true },
  cancelReason: { type: String, trim: true, minlength: 3, maxlength: 300, required: cancelled },
  cancelledBy: { type: ObjectId, ref: 'User', required: cancelled },
  cancelledAt: { type: Date, required: cancelled },
  createdBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
}, { timestamps: true });

schema.index({ createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ createdBy: 1, createdAt: -1 });
schema.index({ 'customer.phone': 1 });
schema.index({ 'customer.customerId': 1, createdAt: -1 });
// A safety net against selling one physical piece twice: a piece can be on only one completed invoice.
// Cancelling an invoice frees its pieces again.
schema.index({ 'items.item': 1 }, { unique: true, partialFilterExpression: { status: 'completed' } });

schema.pre('validate', function check() {
  if (this.isNew) {
    this.isWalkIn = !this.customer?.name && !this.customer?.phone;
    const seen = new Set();
    for (const [i, entry] of this.items.entries()) {
      const id = String(entry.item);
      if (seen.has(id)) this.invalidate(`items.${i}.item`, 'The same item cannot be on an invoice twice');
      seen.add(id);
      const billed = entry.weight?.points;
      if (Number.isInteger(billed)) entry.weight.set({ ...part(billed), points: billed });
      if (toPaisa(entry.goldValue) + toPaisa(entry.makingCharge) + toPaisa(entry.otherCharges) !== toPaisa(entry.total)) {
        this.invalidate(`items.${i}.total`, 'Item total must equal gold value plus making charge plus other charges');
      }
    }
    this.subtotal = addMoney(this.items.map((entry) => entry.total ?? 0));
    this.grandTotal = this.subtotal;
  } else if (this.isModified('items') || this.isModified('customer') || this.isModified('subtotal') || this.isModified('grandTotal')) {
    this.invalidate('items', 'An issued invoice cannot be changed');
  }
  // Cancellation details belong to cancelled invoices only.
  if (this.status === 'completed' && (this.cancelReason || this.cancelledBy || this.cancelledAt)) {
    this.invalidate('status', 'A completed invoice cannot have cancellation details');
  }
});

// Invoices are never deleted or replaced: a wrong one is cancelled, and the record stays.
const blocked = () => { throw new Error('Invoices cannot be deleted or replaced'); };
schema.pre(['deleteMany', 'findOneAndDelete', 'replaceOne', 'findOneAndReplace'], blocked);
schema.pre(['deleteOne'], { document: true, query: true }, blocked);

export const SalesInvoice = mongoose.model('SalesInvoice', schema);