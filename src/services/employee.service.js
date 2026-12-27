import mongoose from 'mongoose';
import { Employee } from '../models/Employee.js';
import { EmployeeCounter } from '../models/EmployeeCounter.js';
import { EmployeeOption } from '../models/EmployeeOption.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { normalizeMobile } from '../utils/mobile.js';
import { pagination, paging, searchPattern } from '../utils/query.js';

const DEFAULT_DEPARTMENTS = ['Management', 'Sales', 'Accounts', 'Inventory', 'Administration', 'Security'];
const keyOf = (name) => name.toLowerCase().replace(/\s+/g, ' ');

const populate = (query, withUser) => query
  .populate('department designation', 'name')
  .populate('createdBy updatedBy', 'name')
  .populate(withUser ? { path: 'user', select: 'name email role isActive' } : []);

// Login account details are only for people who may manage employees.
const present = (employee, withUser) => {
  const data = employee.toObject();
  delete data.mobileKey;
  delete data.photoPublicId;
  if (!withUser) delete data.user;
  return data;
};

async function find(id) {
  const employee = await Employee.findById(id);
  if (!employee) throw new AppError(404, 'Employee not found');
  return employee;
}

export async function getEmployee(id, withUser) {
  const employee = await populate(Employee.findById(id), withUser);
  if (!employee) throw new AppError(404, 'Employee not found');
  return present(employee, withUser);
}

export async function listEmployees({ search, status, employmentType, department, from, to, sort = 'createdAt', order = 'desc', page, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (employmentType) filter.employmentType = employmentType;
  if (department) filter.department = department;
  if (from || to) filter.joiningDate = mongoose.trusted({ ...(from && { $gte: from }), ...(to && { $lte: to }) });
  if (search) {
    const pattern = searchPattern(search);
    const designations = await EmployeeOption.find({ kind: 'designation', name: pattern }).distinct('_id');
    filter.$or = [{ employeeId: pattern }, { name: pattern }, { designation: mongoose.trusted({ $in: designations }) }];
    if (/^[\d০-৯+ ()-]+$/.test(search)) {
      const number = normalizeMobile(search);
      if (number) filter.$or.push({ mobileKey: searchPattern(number) });
    }
  }
  const { current, size } = paging(page, limit, 20);
  const direction = order === 'asc' ? 1 : -1;
  const [rows, total] = await Promise.all([
    populate(Employee.find(filter).sort({ [sort]: direction, _id: direction }).skip((current - 1) * size).limit(size), false),
    Employee.countDocuments(filter),
  ]);
  return { data: rows.map((e) => present(e, false)), pagination: pagination(current, size, total) };
}

// A newly chosen department or designation must exist and be active.
async function checkOptions(data, current) {
  for (const kind of ['department', 'designation']) {
    if (data[kind] === undefined || data[kind] === String(current?.[kind])) continue;
    if (!await EmployeeOption.exists({ _id: data[kind], kind, isActive: true })) throw new AppError(400, `Invalid ${kind}`);
  }
}

// Family members may share a phone, so a repeated number only asks for confirmation.
async function checkMobile(mobileKey, confirmed, ownId) {
  if (confirmed) return;
  const others = await Employee.find({ mobileKey }).select('name employeeId').limit(3);
  const other = others.find((e) => e.id !== ownId);
  if (other) throw new AppError(409, `This mobile number is already used by: ${other.name} (${other.employeeId})`);
}

function checkDates({ dateOfBirth, joiningDate }) {
  if (joiningDate <= dateOfBirth) throw new AppError(400, 'Joining date must be after the date of birth');
}

export async function createEmployee({ allowSharedMobile, ...data }, userId) {
  checkDates(data);
  await checkOptions(data);
  const mobileKey = normalizeMobile(data.mobile);
  await checkMobile(mobileKey, allowSharedMobile);

  // The counter and the employee are saved together: no duplicate IDs, and a failed save leaves no gap.
  // withTransaction retries when two requests touch the counter at the same time.
  const session = await mongoose.startSession();
  let id;
  try {
    await session.withTransaction(async () => {
      const { seq } = await EmployeeCounter.findOneAndUpdate({ _id: 'employee' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
      const [employee] = await Employee.create([{ ...data, mobileKey, employeeId: `PB-EMP-${String(seq).padStart(4, '0')}`, createdBy: userId }], { session });
      id = employee.id;
    });
  } finally {
    await session.endSession();
  }
  return getEmployee(id, false);
}

export async function updateEmployee(id, { allowSharedMobile, ...data }, userId) {
  const employee = await find(id);
  await checkOptions(data, employee);
  if (data.mobile !== undefined) {
    data.mobileKey = normalizeMobile(data.mobile);
    if (data.mobileKey !== employee.mobileKey) await checkMobile(data.mobileKey, allowSharedMobile, employee.id);
  }
  employee.set({ ...data, updatedBy: userId });
  checkDates(employee);
  await employee.save();
  return getEmployee(id, false);
}

export async function setStatus(id, status, userId) {
  const employee = await find(id);
  employee.set({ status, updatedBy: userId });
  await employee.save();
  return getEmployee(id, true);
}

export async function linkUser(id, userId, actorId) {
  const employee = await find(id);
  if (userId && !await User.exists({ _id: userId })) throw new AppError(404, 'User account not found');
  employee.set({ user: userId ?? undefined, updatedBy: actorId });
  try {
    await employee.save(); // the unique index stops one account being linked twice, even concurrently
  } catch (error) {
    if (error.code !== 11000) throw error;
    throw new AppError(409, 'This user account is already linked to another employee');
  }
  return getEmployee(id, true);
}

// Accounts not yet linked to anyone. Only safe fields are selected.
export async function linkableUsers() {
  const taken = await Employee.distinct('user');
  return User.find({ _id: mongoose.trusted({ $nin: taken }) }).select('name email role isActive').sort({ name: 1 }).limit(500);
}

export async function listOptions() {
  if (!await EmployeeOption.exists({ kind: 'department' })) {
    await Promise.all(DEFAULT_DEPARTMENTS.map((name) => EmployeeOption.updateOne(
      { kind: 'department', nameKey: keyOf(name) }, { $setOnInsert: { name, isActive: true } }, { upsert: true },
    )));
  }
  return EmployeeOption.find().select('kind name isActive').sort({ name: 1 });
}

async function saveOption(option) {
  try {
    return await option.save();
  } catch (error) {
    if (error.code !== 11000) throw error;
    throw new AppError(409, 'This name already exists');
  }
}

export const createOption = ({ kind, name }) => saveOption(new EmployeeOption({ kind, name, nameKey: keyOf(name) }));

export async function updateOption(id, data) {
  const option = await EmployeeOption.findById(id);
  if (!option) throw new AppError(404, 'Record not found');
  option.set({ ...data, ...(data.name && { nameKey: keyOf(data.name) }) });
  return saveOption(option);
}
