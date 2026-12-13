import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', true);

mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
mongoose.connection.on('disconnected', () => logger.info('MongoDB disconnected'));
mongoose.connection.on('error', (error) => logger.error('MongoDB error', error));

let retryTimer;
let closing = false;

// The driver reconnects by itself after a first success; this covers a failed first attempt.
export async function connectDB(uri) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  } catch (error) {
    if (closing) return;
    logger.error('MongoDB connection failed, retrying in 10s', error);
    retryTimer = setTimeout(() => connectDB(uri), 10000);
  }
}

export async function disconnectDB() {
  closing = true;
  clearTimeout(retryTimer);
  await mongoose.disconnect();
}

export const getDbStatus = () => mongoose.STATES[mongoose.connection.readyState];
