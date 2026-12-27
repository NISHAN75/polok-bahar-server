import { InvoiceCounter } from '../models/InvoiceCounter.js';
import { Setting, SETTINGS_ID } from '../models/Setting.js';
import { dhakaDate } from '../utils/goldRate.js';

// The invoice year is the business year in Bangladesh, not the server's (UTC) year.
export const invoiceYear = (date = new Date()) => Number(dhakaDate(date).slice(0, 4));
// The counter never restarts when the style changes, so a number can never repeat.
export const formatInvoiceNumber = (year, seq, { prefix = 'PB', yearStyle = 'long', digits = 6 } = {}) =>
  `${prefix}-${yearStyle === 'short' ? String(year).slice(-2) : year}-${String(seq).padStart(digits, '0')}`;

// The next invoice number. It must run inside the same transaction that saves the invoice:
// then a failed sale rolls the number back (no gaps), and two concurrent sales can never get the same number.
// One upsert does everything, including creating the year's counter on its first sale. If two sales race for
// that first number, or a counter appears after this transaction's snapshot was taken, MongoDB reports a write
// conflict and the transaction (withTransaction) simply runs again, so the caller needs no special handling.
export async function nextInvoiceNumber(session, date = new Date()) {
  if (!session?.inTransaction()) throw new Error('nextInvoiceNumber must run inside a transaction');
  const year = invoiceYear(date);
  const counter = await InvoiceCounter.findOneAndUpdate({ _id: year }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
  const settings = await Setting.findById(SETTINGS_ID).select('invoice').session(session);
  return { invoiceNo: formatInvoiceNumber(year, counter.seq, settings?.invoice), year, seq: counter.seq };
}