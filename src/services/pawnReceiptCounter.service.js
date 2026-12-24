import { PawnReceiptCounter } from '../models/PawnReceiptCounter.js';
import { dhakaDate } from '../utils/goldRate.js';

// Must run inside the transaction that saves the payment, so a failed save leaves no gap in the receipt numbers.
export async function nextReceiptNo(session, date = new Date()) {
  if (!session?.inTransaction()) throw new Error('nextReceiptNo must run inside a transaction');
  const year = Number(dhakaDate(date).slice(0, 4));
  const { seq } = await PawnReceiptCounter.findOneAndUpdate({ _id: year }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
  return `RC-${year}-${String(seq).padStart(6, '0')}`;
}