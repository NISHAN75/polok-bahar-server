import mongoose from 'mongoose';

// One document per invoice year. The _id is the year itself, so MongoDB guarantees one counter per year.
// "seq" is the last invoice number handed out; it only ever goes up, inside the sale's transaction.
const schema = new mongoose.Schema({
  _id: { type: Number, min: 2000, max: 9999 },
  seq: { type: Number, required: true, default: 0, min: 0 },
}, { versionKey: false });

export const InvoiceCounter = mongoose.model('InvoiceCounter', schema);