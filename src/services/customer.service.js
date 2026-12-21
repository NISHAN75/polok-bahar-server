import { Customer } from '../models/Customer.js';
import { AppError } from '../utils/AppError.js';
import { normalizeMobile } from '../utils/mobile.js';
import { pagination, paging, searchPattern } from '../utils/query.js';

// The keys are always derived here, never taken from the client.
const withKeys = (data) => ({
  ...data,
  ...(data.mobile !== undefined && { mobileKey: normalizeMobile(data.mobile) }),
  ...(data.altMobile !== undefined && { altMobileKey: normalizeMobile(data.altMobile) }),
});

// The unique index decides, so two simultaneous requests cannot both save the same number.
async function saveUnique(customer) {
  try {
    return await customer.save();
  } catch (error) {
    if (error.code !== 11000) throw error;
    const other = await Customer.findOne({ mobileKey: customer.mobileKey }).select('name isActive');
    const who = other ? `: ${other.name}${other.isActive ? '' : ' (inactive)'}` : '';
    throw new AppError(409, `A customer with this mobile number already exists${who}`);
  }
}

export async function listCustomers({ search, status, type, page, limit }) {
  const filter = {};
  if (status) filter.isActive = status === 'active';
  if (type) filter.type = type;
  if (search) {
    const name = searchPattern(search);
    filter.$or = [{ name }];
    // A search made of digits also matches both mobile numbers, however they were typed.
    if (/^[\d০-৯+ ()-]+$/.test(search)) {
      const number = normalizeMobile(search);
      if (number) filter.$or.push({ mobileKey: searchPattern(number) }, { altMobileKey: searchPattern(number) });
    }
  }
  const { current, size } = paging(page, limit, 20);
  const [data, total] = await Promise.all([
    Customer.find(filter).sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size),
    Customer.countDocuments(filter),
  ]);
  return { data, pagination: pagination(current, size, total) };
}

export async function getCustomer(id) {
  const customer = await Customer.findById(id);
  if (!customer) throw new AppError(404, 'Customer not found');
  return customer;
}

export const createCustomer = (data, userId) => saveUnique(new Customer({ ...withKeys(data), createdBy: userId }));

export async function updateCustomer(id, data, userId) {
  const customer = await getCustomer(id);
  customer.set({ ...withKeys(data), updatedBy: userId });
  return saveUnique(customer);
}