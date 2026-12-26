import mongoose from 'mongoose';

// One document per year; "seq" is the last pawn number handed out in that year.
const schema = new mongoose.Schema({
  _id: { type: Number, min: 2000, max: 19999 },
  seq: { type: Number, required: true, default: 0, min: 0 },
}, { versionKey: false });

export const PawnCounter = mongoose.model('PawnCounter', schema);