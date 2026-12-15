import multer from 'multer';
import { AppError } from '../utils/AppError.js';

const parse = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 } }).single('image');

// Checks the file's first bytes; names and MIME types from the browser can be faked.
const isImage = (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  || b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  || (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP');

export function imageUpload(req, res, next) {
  parse(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'Image must be 5 MB or smaller'));
    if (error) return next(new AppError(400, 'Send one image file'));
    if (!req.file || !isImage(req.file.buffer)) return next(new AppError(400, 'Only JPG, PNG or WebP images are allowed'));
    return next();
  });
}