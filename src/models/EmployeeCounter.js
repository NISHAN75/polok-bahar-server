import mongoose from 'mongoose';

// A single document; "seq" is the last employee number handed out.
const schema = new mongoose.Schema({
  _id: { type: String },
  seq: { type: Number, required: true, default: 0, min: 0 },
}, { versionKey: false });

export const EmployeeCounter = mongoose.model('EmployeeCounter', schema);
