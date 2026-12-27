import mongoose from 'mongoose';
import { PURITIES } from '../utils/goldRate.js';
import { metalField } from '../utils/metal.js';
import { toPaisa } from '../utils/pricing.js';
import { MAX_POINTS } from '../utils/weight.js';

const { ObjectId } = mongoose.Schema.Types;
export const PAWN_STATUSES = ['active', 'settled', 'returned', 'cancelled'];
export const MAX_PAWN_ITEMS = 20;

const text = (max, required = false) => ({ type: String, trim: true, maxlength: max, required, ...(!required && { default: '' }) });

// Copy of the customer at pawn time, so an old ticket never changes.
const customer = new mongoose.Schema({
  customerId: { type: ObjectId, ref: 'Customer', required: true },
  name: text(120, true),
  mobile: text(30, true),
  address: text(300),
  photo: { type: String, default: '' },
  photoPublicId: { type: String, default: '' },
}, { _id: false });

const item = new mongoose.Schema({
  name: text(120, true),
  description: text(500),
  metal: metalField(),
  purity: { type: String, enum: [...PURITIES, ''], default: '' },
  points: { type: Number, required: true, min: 1, max: MAX_POINTS, validate: { validator: Number.isInteger, message: 'Weight must be whole points' } },
  image: { type: String, default: '' }, // photo or hand-drawn sketch
  imagePublicId: { type: String, default: '' },
});

// Filled when the loan is closed. A pawn can be settled only once.
const settlement = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  principal: { type: Number, required: true, min: 0 }, // what was still owed on that date
  interest: { type: Number, required: true, min: 0 },
  amount: { type: Number, required: true, min: 0 }, // principal + interest, paid in the final payment
  payment: { type: ObjectId, ref: 'PawnPayment', default: null }, // null when nothing was left to pay
  settledBy: { type: ObjectId, ref: 'User', required: true },
  settledAt: { type: Date, required: true },
}, { _id: false });

// A correction of the outstanding principal or the rate. Only ever added, never changed, so it is also the history.
const adjustment = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  oldPrincipal: { type: Number, required: true, min: 0 },
  newPrincipal: { type: Number, required: true, min: 0 },
  oldRateBp: { type: Number, required: true, min: 0, max: 10000 },
  newRateBp: { type: Number, required: true, min: 0, max: 10000 },
  reason: text(300, true),
  createdBy: { type: ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

// What was corrected, by whom and why. Only ever added.
const edit = new mongoose.Schema({
  changes: { type: [String], required: true },
  reason: text(300, true),
  by: { type: ObjectId, ref: 'User', required: true },
  at: { type: Date, default: Date.now },
}, { _id: false });

// A pawn entered by mistake is cancelled, never deleted.
const cancellation = new mongoose.Schema({
  date: { type: String, required: true },
  reason: text(300, true),
  by: { type: ObjectId, ref: 'User', required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  serialNo: { type: String, required: true, unique: true, immutable: true },
  ticketNo: { type: String, required: true, unique: true, immutable: true },
  // Which pawn register the entry belongs to. Pawns saved before this field existed are in register 1.
  book: { type: Number, enum: [1, 2], default: 1, immutable: true },
  customer: { type: customer, required: true },
  pawnDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  items: { type: [item], validate: { validator: (v) => v.length >= 1 && v.length <= MAX_PAWN_ITEMS, message: `A pawn needs 1 to ${MAX_PAWN_ITEMS} items` } },
  loanAmount: { type: Number, required: true, min: 1, max: 100000000000, validate: { validator: (v) => Math.abs(v * 100 - toPaisa(v)) < 1e-6, message: 'Amount must be in whole paisa' } },
  notes: text(500),
  // Interest rate for this pawn: hundredths of a percent a month (200 = 2%, i.e. 2 taka per 100 taka per month).
  interestRateBp: { type: Number, default: 200, min: 0, max: 10000, validate: { validator: Number.isInteger, message: 'Rate must be a whole number of basis points' } },
  // How interest is counted. No default on purpose: pawns saved before this field existed stay on the daily rule.
  interestRule: { type: String, enum: ['daily', 'anniversary'], immutable: true },
  adjustments: { type: [adjustment], default: [] },
  edits: { type: [edit], default: [] },
  cancellation: { type: cancellation, default: undefined },
  status: { type: String, enum: PAWN_STATUSES, default: 'active' },
  settlement: { type: settlement, default: undefined },
  createdBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });

schema.index({ createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ 'customer.customerId': 1, createdAt: -1 });

export const Pawn = mongoose.model('Pawn', schema);