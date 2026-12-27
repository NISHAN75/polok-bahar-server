import { PawnCounter } from '../models/PawnCounter.js';
import { dhakaDate } from '../utils/goldRate.js';

const format = (prefix, year, seq) => `${prefix}-${year}-${String(seq).padStart(6, '0')}`;

// Must run inside the transaction that saves the pawn, so a failed save leaves no gap.
export async function nextPawnNumbers(session, book = 1, date = new Date()) {
  if (!session?.inTransaction()) throw new Error('nextPawnNumbers must run inside a transaction');
  const year = Number(dhakaDate(date).slice(0, 4));
  const { seq } = await PawnCounter.findOneAndUpdate({ _id: book === 2 ? year + 10000 : year }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
  return { serialNo: format(book === 2 ? 'PW2' : 'PW', year, seq), ticketNo: format(book === 2 ? 'PT2' : 'PT', year, seq) };
}