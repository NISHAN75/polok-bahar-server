import mongoose from 'mongoose';
import { ProductItem } from '../models/ProductItem.js';
import { MAX_INVOICE_ITEMS } from '../models/SalesInvoice.js';
import { AppError } from '../utils/AppError.js';
import { dhakaDate } from '../utils/goldRate.js';
import { addMoney, priceItem } from '../utils/pricing.js';
import { AVAILABLE } from '../utils/stock.js';
import { part } from '../utils/weight.js';
import { getApplicableRate } from './goldRate.service.js';

const PRODUCT_FIELDS = 'metal nameBn nameEn sku makingCharge otherCharges';

// The weight a sale is priced on. The stock list prices the net gold weight (netPoints), and the
// invoice must show the same price, so this is the one place that decides it.
export const billablePoints = (item) => item.netPoints;

// One invoice line from an item, its product and the rate in force: a pure function, no database.
export function buildLine({ item, product, rate }) {
  const points = billablePoints(item);
  const price = priceItem({ points, ratePerBhori: rate.ratePerBhori, makingCharge: product.makingCharge, otherCharges: product.otherCharges });
  return {
    item: item._id,
    product: product._id,
    productName: { bn: product.nameBn, en: product.nameEn },
    sku: product.sku,
    serial: item.serial,
    metal: item.metal,
    purity: item.purity,
    grossPoints: item.grossPoints,
    stonePoints: item.stonePoints,
    weight: part(points), // { vori, ana, roti, point, points, grams }
    rate: { rateId: rate._id, ratePerGram: rate.ratePerGram, ratePerBhori: rate.ratePerBhori, effectiveDate: rate.effectiveDate },
    goldValue: price.goldValue,
    makingCharge: price.makingCharge,
    otherCharges: price.otherCharges,
    total: price.total,
  };
}

// Invoice totals from priced lines. There is no tax, discount or payment, so the grand total is the subtotal.
export function buildTotals(lines) {
  const subtotal = addMoney(lines.map((line) => line.total));
  return { subtotal, grandTotal: subtotal };
}

// Prices a sale from item ids alone. The client sends ids and nothing else: every weight, rate and price
// is read from the database here, so no submitted price can ever reach an invoice.
// Pass the sale's { session } so the items are read inside the same transaction that will claim them.
// The result is ready for SalesInvoice: { pricedOn, items, subtotal, grandTotal }.
export async function priceSale(itemIds, { session, date = dhakaDate() } = {}) {
  if (!Array.isArray(itemIds) || itemIds.length < 1 || itemIds.length > MAX_INVOICE_ITEMS) throw new AppError(400, `Choose 1 to ${MAX_INVOICE_ITEMS} items`);
  if (!itemIds.every((id) => mongoose.isObjectIdOrHexString(id))) throw new AppError(400, 'Invalid item id');
  const ids = itemIds.map(String);
  if (new Set(ids).size !== ids.length) throw new AppError(400, 'The same item cannot be added twice');

  const found = await ProductItem.find({ _id: mongoose.trusted({ $in: ids }) }).session(session ?? null).populate('product', PRODUCT_FIELDS);
  const byId = new Map(found.map((item) => [String(item._id), item]));
  const items = ids.map((id) => byId.get(id));
  if (items.some((item) => !item)) throw new AppError(404, 'One or more items were not found');
  for (const item of items) {
    if (!item.product) throw new AppError(409, `The product of item #${item.serial} no longer exists`);
    if (item.status !== AVAILABLE) throw new AppError(409, `${item.product.sku} #${item.serial} is not available for sale`);
  }

  // One rate per metal and purity, all for the same business date, so every line is priced consistently.
  const key = (item) => `${item.metal} ${item.purity}`;
  const kinds = [...new Map(items.map((item) => [key(item), item])).values()];
  const rates = new Map(await Promise.all(kinds.map(async (item) => [key(item), await getApplicableRate(item.purity, date, item.metal)])));
  const missing = kinds.filter((item) => !rates.get(key(item)));
  if (missing.length) {
    const { metal } = missing[0];
    const purities = missing.filter((item) => item.metal === metal).map((item) => item.purity);
    throw new AppError(409, `No ${metal} rate is set for ${purities.join(', ')}. Add it before selling`);
  }

  const lines = items.map((item) => buildLine({ item, product: item.product, rate: rates.get(key(item)) }));
  return { pricedOn: date, items: lines, ...buildTotals(lines) };
}