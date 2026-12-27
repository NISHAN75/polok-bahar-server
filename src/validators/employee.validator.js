import { EMPLOYEE_STATUSES, EMPLOYMENT_TYPES, GENDERS } from '../models/Employee.js';
import { OPTION_KINDS } from '../models/EmployeeOption.js';
import { dhakaDate } from '../utils/goldRate.js';
import { AppError } from '../utils/AppError.js';
import { isMobile } from '../utils/mobile.js';

const fail = (message) => { throw new AppError(400, message); };
const isId = (value) => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1900-01-01'
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (body, allowed) => {
  if (!isObject(body)) fail('Invalid request');
  const extra = Object.keys(body).find((key) => !allowed.includes(key));
  if (extra !== undefined) fail(`Unexpected field: ${extra.slice(0, 40)}`);
};
const readText = (value, label, max, required) => {
  if (typeof value !== 'string') fail(`${label} must be text`);
  const clean = value.normalize('NFC').trim();
  if (clean.length > max) fail(`${label} is too long`);
  if (required && !clean) fail(`${label} is required`);
  return clean;
};

// field: [max length, required]
const TEXT = {
  name: [120, true], gender: [10, true], dateOfBirth: [10, true], mobile: [30, true], email: [254, false],
  presentAddress: [300, true], permanentAddress: [300, true], designation: [24, true], department: [24, true],
  joiningDate: [10, true], employmentType: [20, true], notes: [1000, false],
};
const CONTACT = { name: 120, relationship: 60, phone: 30 };

export const validateEmployee = (partial) => (req, res, next) => {
  const body = req.body;
  // employeeId, status, user, photo and the audit fields are not accepted here.
  onlyKeys(body, [...Object.keys(TEXT), 'emergencyContact', 'allowSharedMobile']);
  const data = {};
  for (const [field, [max, required]] of Object.entries(TEXT)) {
    if (partial && body[field] === undefined) continue;
    data[field] = readText(body[field] ?? '', field, max, required);
  }
  if (!partial || body.emergencyContact !== undefined) {
    const contact = body.emergencyContact;
    onlyKeys(contact, Object.keys(CONTACT));
    data.emergencyContact = Object.fromEntries(Object.entries(CONTACT).map(([key, max]) => [key, readText(contact[key] ?? '', `emergencyContact.${key}`, max, true)]));
  }
  if ('gender' in data && !GENDERS.includes(data.gender)) fail('Invalid gender');
  if ('employmentType' in data && !EMPLOYMENT_TYPES.includes(data.employmentType)) fail('Invalid employmentType');
  for (const field of ['department', 'designation']) if (field in data && !isId(data[field])) fail(`Invalid ${field}`);
  for (const field of ['dateOfBirth', 'joiningDate']) if (field in data && !isDate(data[field])) fail(`Invalid ${field}`);
  if (data.dateOfBirth > dhakaDate(new Date())) fail('Date of birth cannot be in the future');
  if ('mobile' in data && !isMobile(data.mobile)) fail('Invalid mobile');
  if (data.emergencyContact && !isMobile(data.emergencyContact.phone)) fail('Invalid emergency contact phone');
  if (data.email && !/^\S+@\S+\.\S+$/.test(data.email)) fail('Invalid email');
  if (!Object.keys(data).length) fail('Nothing to update');
  data.allowSharedMobile = body.allowSharedMobile === true;
  req.body = data;
  next();
};

export function validateStatus(req, res, next) {
  onlyKeys(req.body, ['status']);
  if (!EMPLOYEE_STATUSES.includes(req.body.status)) fail('Invalid status');
  next();
}

export function validateUserLink(req, res, next) {
  onlyKeys(req.body, ['userId']);
  if (req.body.userId !== null && !isId(req.body.userId)) fail('Invalid userId');
  next();
}

export const validateOption = (partial) => (req, res, next) => {
  const body = req.body;
  onlyKeys(body, partial ? ['name', 'isActive'] : ['kind', 'name']);
  const data = {};
  if (!partial) data.kind = OPTION_KINDS.includes(body.kind) ? body.kind : fail('Invalid kind');
  if (!partial || body.name !== undefined) data.name = readText(body.name ?? '', 'name', 80, true);
  if (body.isActive !== undefined) data.isActive = typeof body.isActive === 'boolean' ? body.isActive : fail('isActive must be true or false');
  if (!Object.keys(data).length) fail('Nothing to update');
  req.body = data;
  next();
};

export function validateEmployeeQuery(req, res, next) {
  const query = {};
  for (const key of ['search', 'status', 'employmentType', 'department', 'from', 'to', 'sort', 'order', 'page', 'limit']) {
    const value = req.query[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || value.length > 80) fail(`Invalid ${key}`);
    query[key] = value.normalize('NFC').trim();
  }
  if (query.status && !EMPLOYEE_STATUSES.includes(query.status)) fail('Invalid status');
  if (query.employmentType && !EMPLOYMENT_TYPES.includes(query.employmentType)) fail('Invalid employmentType');
  if (query.department && !isId(query.department)) fail('Invalid department');
  for (const key of ['from', 'to']) if (query[key] && !isDate(query[key])) fail(`Invalid ${key}`);
  if (query.sort && !['createdAt', 'employeeId', 'name', 'joiningDate'].includes(query.sort)) fail('Invalid sort');
  if (query.order && !['asc', 'desc'].includes(query.order)) fail('Invalid order');
  res.locals.query = query;
  next();
}
