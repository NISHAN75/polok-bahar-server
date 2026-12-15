import mongoose from 'mongoose';
import { ALL_PERMISSIONS, ROLES } from '../config/permissions.js';

const session = new mongoose.Schema({ sid: String, tokenHash: String, expiresAt: Date }, { _id: false });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  avatar: { type: String, default: '' },
  avatarPublicId: { type: String, default: '' },
  phone: { type: String, trim: true, default: '' },
  role: { type: String, enum: ROLES, required: true },
  permissions: [{ type: String, enum: ALL_PERMISSIONS }],
  isActive: { type: Boolean, default: true },
  lastLogin: Date,
  sessions: { type: [session], select: false },
}, { timestamps: true });

// Only one owner can ever exist.
userSchema.index({ role: 1 }, { unique: true, partialFilterExpression: { role: 'owner' } });

export const User = mongoose.model('User', userSchema);