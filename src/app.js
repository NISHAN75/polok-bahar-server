import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';
import { errorHandler } from './middleware/error.middleware.js';
import { notFound } from './middleware/notFound.middleware.js';
import routes from './routes/index.js';
import { AppError } from './utils/AppError.js';

export function createApp({ nodeEnv, clientOrigins }) {
  const app = express();
  // Behind the host's proxy, so rate limits count each visitor's own IP.
  if (nodeEnv === 'production') app.set('trust proxy', 1);
  app.use(helmet());
  // Logs the path without the query string, which may carry private values.
  morgan.token('path', (req) => req.originalUrl.split('?')[0]);
  app.use(morgan(':method :path :status :response-time ms', { skip: () => nodeEnv === 'test' }));
  app.use(cors({
    credentials: true,
    origin(origin, done) {
      // Requests without an Origin header (curl, uptime monitors) are not subject to CORS.
      if (!origin || clientOrigins.includes(origin)) return done(null, true);
      return done(new AppError(403, 'Origin not allowed'));
    },
  }));
  app.use('/api', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests. Try again later.' },
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api/v1', routes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}