import mongoose from 'mongoose';

// One document per year; "seq" is the last receipt number handed out in that year.
const schema = new mongoose.Schema({
  _id: { type: Number, min: 2000, max: 9999 },
  seq: { type: Number, required: true, default: 0, min: 0 },
}, { versionKey: false });

export const PawnReceiptCounter = mongoose.model('PawnReceiptCounter', schema);