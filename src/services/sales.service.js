import mongoose from 'mongoose';
import { Customer } from '../models/Customer.js';
import { ProductItem } from '../models/ProductItem.js';
import { SalesInvoice } from '../models/SalesInvoice.js';
import { AppError } from '../utils/AppError.js';
import { pagination, paging, searchPattern } from '../utils/query.js';
import { AVAILABLE, statusMovement } from '../utils/stock.js';
import { recordMovements } from './inventory.service.js';
import { nextInvoiceNumber } from './invoiceCounter.service.js';
import { listAllItems } from './item.service.js';
import { priceSale } from './salesPricing.service.js';

const SOLD = 'sold';
const SORT_FIELDS = { createdAt: 'createdAt', invoiceNo: 'invoiceNo', grandTotal: 'grandTotal' };

// Everything in a sale or a cancellation is saved together or not at all.
// withTransaction runs the callback again after a transient conflict, so the callback must only use its session.
async function transaction(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session), { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
}

// The unique indexes are the last safety net: they turn a lost race into a clean 409.
const guard = (promise) => promise.catch((error) => {
  if (error.code === 11000) throw new AppError(409, 'These items were just sold by someone else. Refresh and try again');
  throw error;
});

// One stock movement for an invoice line. The weight is the one on the invoice, which is the item's net weight.
const movementFor = (line, from, to, invoice, note) => ({
  item: { _id: line.item, product: line.product, serial: line.serial, metal: line.metal, purity: line.purity, netPoints: line.weight.points },
  ...statusMovement(from, to, line.weight.points),
  fromStatus: from,
  toStatus: to,
  note,
  invoice: invoice._id,
});

// POS: only pieces that are in stock, priced by the same function as the Inventory list.
// The price is never taken from the client. status is fixed here, so the query cannot ask for anything else.
export const posItems = ({ search, category, metal, purity, page, limit }) => listAllItems({ search, category, metal, purity, page, limit, status: AVAILABLE });

const shapeInvoice = (invoice) => {
  const data = invoice.toObject();
  return {
    _id: data._id,
    invoiceNo: data.invoiceNo,
    status: data.status,
    isWalkIn: data.isWalkIn,
    customer: data.customer,
    items: data.items.map(({ _id, ...line }) => line),
    subtotal: data.subtotal,
    grandTotal: data.grandTotal,
    cancellation: data.status === 'cancelled'
      ? { reason: data.cancelReason, cancelledAt: data.cancelledAt, cancelledBy: data.cancelledBy ? { _id: data.cancelledBy._id, name: data.cancelledBy.name } : null }
      : null,
    createdBy: data.createdBy ? { _id: data.createdBy._id, name: data.createdBy.name } : null,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
};

export async function getSale(id) {
  const invoice = await SalesInvoice.findById(id).populate('createdBy cancelledBy', 'name');
  if (!invoice) throw new AppError(404, 'Invoice not found');
  return shapeInvoice(invoice);
}

// The invoice keeps its own copy, so editing the customer later never changes an issued invoice.
async function customerSnapshot(customerId, session) {
  const found = await Customer.findById(customerId).session(session);
  if (!found?.isActive) throw new AppError(400, 'Choose an active customer');
  return { customerId: found._id, name: found.name, phone: found.mobileKey, address: found.address };
}

// The client sends item ids and a saved customer id or typed details, nothing else. Every price comes from priceSale.
export async function createSale({ itemIds, customer, customerId }, userId) {
  const id = await guard(transaction(async (session) => {
    // 1-5: read the items inside the transaction, check they are in stock, price them on the server.
    const priced = await priceSale(itemIds, { session });
    const ids = priced.items.map((line) => line.item);

    // 8: claim the items. The filter only matches pieces still in stock, so of two sales for the same piece only one can win.
    const claimed = await ProductItem.updateMany({ _id: mongoose.trusted({ $in: ids }), status: AVAILABLE }, { $set: { status: SOLD, updatedBy: userId } }, { session });
    if (claimed.modifiedCount !== ids.length) throw new AppError(409, 'One or more items were just sold. Refresh and try again');

    // 6-7, 10: the invoice number comes from the same transaction, so a failed sale leaves no gap.
    const { invoiceNo } = await nextInvoiceNumber(session);
    const [invoice] = await SalesInvoice.create([{ invoiceNo, customer: customerId ? await customerSnapshot(customerId, session) : customer, items: priced.items, createdBy: userId }], { session });

    // 9: one OUT movement per item, linked to the invoice.
    await recordMovements(invoice.items.map((line) => movementFor(line, AVAILABLE, SOLD, invoice, `Sold - ${invoiceNo}`)), userId, session);
    return invoice._id;
  }));
  return getSale(id);
}

// A day in Bangladesh already turned into a Date by the validator: { from, to }.
export async function listSales({ search, status, from, to, sort, order, page, limit }) {
  const filter = {};
  if (status !== 'all') filter.status = status;
  if (search) {
    const pattern = searchPattern(search);
    filter.$or = [{ invoiceNo: pattern }, { 'customer.name': pattern }, { 'customer.phone': pattern }];
  }
  if (from || to) filter.createdAt = mongoose.trusted({ ...(from && { $gte: from }), ...(to && { $lte: to }) });
  const { current, size } = paging(page, limit, 20);
  const direction = order === 'asc' ? 1 : -1;
  const [rows, total] = await Promise.all([
    SalesInvoice.find(filter)
      .select('invoiceNo customer isWalkIn items.item grandTotal status cancelledAt createdBy createdAt')
      .sort({ [SORT_FIELDS[sort]]: direction, _id: direction })
      .skip((current - 1) * size).limit(size)
      .populate('createdBy', 'name'),
    SalesInvoice.countDocuments(filter),
  ]);
  const data = rows.map((row) => ({
    _id: row._id,
    invoiceNo: row.invoiceNo,
    customer: { name: row.customer?.name ?? '', phone: row.customer?.phone ?? '' },
    isWalkIn: row.isWalkIn,
    itemCount: row.items.length,
    grandTotal: row.grandTotal,
    status: row.status,
    cancelledAt: row.cancelledAt ?? null,
    createdBy: row.createdBy ? { _id: row.createdBy._id, name: row.createdBy.name } : null,
    createdAt: row.createdAt,
  }));
  return { data, pagination: pagination(current, size, total) };
}

// The invoice is never deleted: it only changes to "cancelled", and its items go back to stock.
export async function cancelSale(id, reason, userId) {
  await guard(transaction(async (session) => {
    // The status is part of the filter, so only a completed invoice can be cancelled, and only once.
    const invoice = await SalesInvoice.findOneAndUpdate(
      { _id: id, status: 'completed' },
      { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: userId, cancelledAt: new Date() } },
      { returnDocument: 'after', session },
    );
    if (!invoice) {
      if (await SalesInvoice.exists({ _id: id }).session(session)) throw new AppError(409, 'Only a completed invoice can be cancelled');
      throw new AppError(404, 'Invoice not found');
    }

    const ids = invoice.items.map((line) => line.item);
    const restored = await ProductItem.updateMany({ _id: mongoose.trusted({ $in: ids }), status: SOLD }, { $set: { status: AVAILABLE, updatedBy: userId } }, { session });
    // If a piece was changed after the sale (for example marked damaged), stock must not be guessed: stop and let a person fix it.
    if (restored.modifiedCount !== ids.length) throw new AppError(409, 'Some items of this invoice are no longer marked as sold, so it cannot be cancelled automatically. Correct their status in Inventory first');

    await recordMovements(invoice.items.map((line) => movementFor(line, SOLD, AVAILABLE, invoice, `Sale cancelled - ${invoice.invoiceNo}`)), userId, session);
  }));
  return getSale(id);
}

// Matches a mobile number however it was typed on an older invoice: spaces, dashes or +880.
function phonePattern(mobileKey) {
  const local = /^01/.test(mobileKey);
  const digits = (local ? mobileKey.slice(1) : mobileKey.replace('+', '')).split('').join('[\\s()-]*');
  const prefix = local ? '(?:(?:\\+|00)?880|0)' : '\\+?';
  return new RegExp(`^${prefix}[\\s()-]*${digits}$`);
}

// Linked invoices, plus older unlinked ones with the same mobile. Nothing on an invoice is changed.
export async function listCustomerSales(customerId, { page, limit }) {
  const customer = await Customer.findById(customerId);
  if (!customer) throw new AppError(404, 'Customer not found');
  const filter = { $or: [
    { 'customer.customerId': customer._id },
    { 'customer.customerId': null, 'customer.phone': phonePattern(customer.mobileKey) },
  ] };
  const { current, size } = paging(page, limit, 10);
  const [rows, total, [sum]] = await Promise.all([
    SalesInvoice.find(filter).select('invoiceNo customer.customerId items.item grandTotal status createdAt')
      .sort({ createdAt: -1, _id: -1 }).skip((current - 1) * size).limit(size),
    SalesInvoice.countDocuments(filter),
    // All pages, completed invoices only: a cancelled sale is not counted.
    SalesInvoice.aggregate([{ $match: { ...filter, status: 'completed' } }, { $group: { _id: null, amount: { $sum: '$grandTotal' } } }]),
  ]);
  const data = rows.map((row) => ({
    _id: row._id,
    invoiceNo: row.invoiceNo,
    createdAt: row.createdAt,
    itemCount: row.items.length,
    grandTotal: row.grandTotal,
    status: row.status,
    linked: Boolean(row.customer?.customerId),
  }));
  return { data, totalSales: Math.round((sum?.amount ?? 0) * 100) / 100, pagination: pagination(current, size, total) };
}