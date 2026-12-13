import jwt from 'jsonwebtoken';
import { createHash, randomUUID } from 'node:crypto';
import { env } from '../config/env.js';

const options = { algorithm: 'HS256' };
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');
export const signAccess = (sub, sid) => jwt.sign({ sub, sid }, env.accessSecret, { ...options, expiresIn: env.accessTtl });
export const signRefresh = (sub, sid, remember) =>
  jwt.sign({ sub, sid, remember, jti: randomUUID() }, env.refreshSecret, { ...options, expiresIn: `${remember ? env.refreshDays : 1}d` });
export const verifyAccess = (token) => jwt.verify(token, env.accessSecret, { algorithms: ['HS256'] });
export const verifyRefresh = (token) => jwt.verify(token, env.refreshSecret, { algorithms: ['HS256'] });