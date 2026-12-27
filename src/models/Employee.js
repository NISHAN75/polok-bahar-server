import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const text = (max, required = false) => ({ type: String, trim: true, maxlength: max, required, ...(!required && { default: '' }) });

export const GENDERS = ['male', 'female', 'other'];
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'temporary'];
export const EMPLOYEE_STATUSES = ['active', 'inactive', 'resigned', 'terminated'];

const schema = new mongoose.Schema({
  employeeId: { type: String, required: true, unique: true, immutable: true },
  name: text(120, true),
  photo: { type: String, default: '' },
  photoPublicId: { type: String, default: '' },
  gender: { type: String, enum: GENDERS, required: true },
  dateOfBirth: text(10, true), // YYYY-MM-DD: a calendar date, so no time zone shifts
  mobile: text(30, true), // as typed
  mobileKey: { type: String, required: true, index: true }, // normalized; deliberately not unique
  email: text(254),
  presentAddress: text(300, true),
  permanentAddress: text(300, true),
  designation: { type: ObjectId, ref: 'EmployeeOption', required: true },
  department: { type: ObjectId, ref: 'EmployeeOption', required: true },
  joiningDate: text(10, true),
  employmentType: { type: String, enum: EMPLOYMENT_TYPES, required: true },
  status: { type: String, enum: EMPLOYEE_STATUSES, default: 'active' },
  emergencyContact: { name: text(120, true), relationship: text(60, true), phone: text(30, true) },
  notes: text(1000),
  user: { type: ObjectId, ref: 'User' }, // optional login account; absent when not linked
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
schema.index({ user: 1 }, { unique: true, partialFilterExpression: { user: { $exists: true } } });
schema.index({ createdAt: -1 });

export const Employee = mongoose.model('Employee', schema);
