import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { permissionsFor } from '../config/permissions.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { hashToken, signAccess, signRefresh, verifyRefresh } from './token.service.js';

// Compared when the email is unknown, so response time does not reveal which emails exist.
const dummyHash = bcrypt.hashSync(randomUUID(), 12);
const expiry = (token) => new Date(verifyRefresh(token).exp * 1000);
const expired = () => new AppError(401, 'Session expired. Please sign in again.');

export const publicUser = (user) => ({
  id: user.id, name: user.name, email: user.email, phone: user.phone, avatar: user.avatar,
  role: user.role, permissions: permissionsFor(user), lastLogin: user.lastLogin,
});

export async function login({ email, password, remember }) {
  const user = await User.findOne({ email }).select('+password');
  const valid = await bcrypt.compare(password, user?.password ?? dummyHash);
  if (!user || !valid) throw new AppError(401, 'Invalid email or password');
  if (!user.isActive) throw new AppError(403, 'This account is disabled');

  const sid = randomUUID();
  const refreshToken = signRefresh(user.id, sid, remember);
  await User.updateOne({ _id: user._id }, { $pull: { sessions: { expiresAt: { $lt: new Date() } } } });
  user.lastLogin = new Date();
  await User.updateOne({ _id: user._id }, {
    lastLogin: user.lastLogin,
    $push: { sessions: { $each: [{ sid, tokenHash: hashToken(refreshToken), expiresAt: expiry(refreshToken) }], $slice: -5 } },
  });
  return { user: publicUser(user), accessToken: signAccess(user.id, sid), refreshToken, remember };
}

export async function refresh(token) {
  let payload;
  try { payload = verifyRefresh(token); } catch { throw expired(); }
  const { sub, sid, remember } = payload;
  const next = signRefresh(sub, sid, remember);
  // Atomic rotation: matches only if this is still the latest token of the session.
  const user = await User.findOneAndUpdate(
    { _id: sub, isActive: true, sessions: mongoose.trusted({ $elemMatch: { sid, tokenHash: hashToken(token) } }) },
    { 'sessions.$.tokenHash': hashToken(next), 'sessions.$.expiresAt': expiry(next) },
    { returnDocument: 'after' },
  );
  if (!user) {
    // A reused or stolen old token ends the whole session.
    await User.updateOne({ _id: sub }, { $pull: { sessions: { sid } } });
    throw expired();
  }
  return { user: publicUser(user), accessToken: signAccess(sub, sid), refreshToken: next, remember };
}

export async function logout(token) {
  try {
    const { sub, sid } = verifyRefresh(token);
    await User.updateOne({ _id: sub }, { $pull: { sessions: { sid } } });
  } catch (error) {
    if (!['JsonWebTokenError', 'TokenExpiredError'].includes(error.name)) throw error;
  }
}