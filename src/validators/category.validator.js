import { AppError } from '../utils/AppError.js';

const limits = { nameBn: 80, nameEn: 80, descriptionBn: 500, descriptionEn: 500 };
const fail = (message) => { throw new AppError(400, message); };

export function validateId(req, res, next) {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) fail('Invalid category id');
  next();
}

export const validateCategory = (partial) => (req, res, next) => {
  const body = req.body ?? {};
  const data = {};
  for (const [field, max] of Object.entries(limits)) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string') fail(`${field} must be text`);
    data[field] = body[field].normalize('NFC').trim().replace(/[ \t]+/g, ' ');
    if (data[field].length > max) fail(`${field} is too long`);
  }
  if ((!partial || 'nameBn' in data) && !/[\u0980-\u09FF]/.test(data.nameBn ?? '')) fail('A Bengali name is required');
  if ((!partial || 'nameEn' in data) && !/[a-z]/i.test(data.nameEn ?? '')) fail('An English name is required');
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') fail('isActive must be true or false');
    data.isActive = body.isActive;
  }
  if (!Object.keys(data).length) fail('Nothing to update');
  req.body = data;
  next();
};

export function validateStatus(req, res, next) {
  if (typeof req.body?.isActive !== 'boolean') fail('isActive must be true or false');
  req.body = { isActive: req.body.isActive };
  next();
}