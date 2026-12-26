import mongoose from 'mongoose';
import { Pawn } from '../models/Pawn.js';
import { PawnPayment } from '../models/PawnPayment.js';
import { AppError } from '../utils/AppError.js';
import { toPaisa } from '../utils/pricing.js';
import { currentRateBp, getLedger, ledgerFor, loadPawn, lockPawn, taka, today } from './pawnPayment.service.js';

// Change the outstanding principal and/or the rate from today. Earlier interest and payments stay as they were.
export async function addAdjustment(pawnId, { principal, rateBp, reason }, userId) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const pawn = await loadPawn(pawnId, session);
      if (pawn.status !== 'active') throw new AppError(409, 'Only an active pawn can be changed');
      await lockPawn(pawnId, session);
      const payments = await PawnPayment.find({ pawn: pawnId }).sort({ createdAt: 1 }).session(session);

      const oldPrincipal = ledgerFor(pawn, payments).summary.principalOutstanding; // paisa
      const newPrincipal = principal === undefined ? oldPrincipal : toPaisa(principal);
      const oldRateBp = currentRateBp(pawn);
      const newRateBp = rateBp ?? oldRateBp;
      if (newPrincipal === oldPrincipal && newRateBp === oldRateBp) throw new AppError(400, 'Nothing to change');

      const entry = { date: today(), oldPrincipal: taka(oldPrincipal), newPrincipal: taka(newPrincipal), oldRateBp, newRateBp, reason, createdBy: userId };
      await Pawn.updateOne({ _id: pawnId }, { $push: { adjustments: entry } }, { session, runValidators: true });
    });
  } finally {
    await session.endSession();
  }
  return getLedger(pawnId);
}
