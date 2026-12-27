import mongoose from 'mongoose';

export const OPTION_KINDS = ['department', 'designation'];

// Departments and designations, managed from the Employees page.
const schema = new mongoose.Schema({
  kind: { type: String, enum: OPTION_KINDS, required: true, immutable: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  nameKey: { type: String, required: true }, // lower case, so "Sales" and "sales" are one
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
schema.index({ kind: 1, nameKey: 1 }, { unique: true });

export const EmployeeOption = mongoose.model('EmployeeOption', schema);
