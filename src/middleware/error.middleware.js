import { logger } from '../utils/logger.js';

const parserMessages = {
  'entity.parse.failed': 'Malformed request body',
  'entity.too.large': 'Request body is too large',
};

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status = error.status >= 400 && error.status < 600 ? error.status : 500;
  if (status >= 500) logger.error(`${req.method} ${req.path} failed`, error);
  const message = parserMessages[error.type] ?? (status < 500 ? error.message : 'Something went wrong');
  res.status(status).json({ success: false, message });
}
