import mongoose from 'mongoose';
import { PawnPayment } from '../models/PawnPayment.js';
import { AppError } from '../utils/AppError.js';
import { planEdit } from '../utils/pawnEdit.js';
import { getPawn } from './pawn.service.js';
import { loadPawn, lockPawn, today } from './pawnPayment.service.js';

// Runs "work" on an active pawn inside a transaction, so a payment cannot slip in while it is being changed.
async function onActivePawn(pawnId, work) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await lockPawn(pawnId, session);
      const pawn = await loadPawn(pawnId, session);
      if (pawn.status !== 'active') throw new AppError(409, 'Only an active pawn can be changed');
      const paid = await PawnPayment.exists({ pawn: pawnId }).session(session);
      await work(pawn, Boolean(paid), session);
    });
  } finally {
    await session.endSession();
  }
  return getPawn(pawnId);
}

export const editPawn = (pawnId, { reason, ...data }, userId) => onActivePawn(pawnId, async (pawn, paid, session) => {
  if (data.pawnDate !== pawn.pawnDate && data.pawnDate > today()) throw new AppError(400, 'Pawn date cannot be in the future');
  const moneyLocked = paid || pawn.adjustments.length > 0;
  const { set, changes } = planEdit(pawn, data, moneyLocked);
  if (!changes.length) throw new AppError(400, 'Nothing to change');
  pawn.set({ ...set, updatedBy: userId });
  pawn.edits.push({ changes, reason, by: userId });
  await pawn.save({ session });
});

export const cancelPawn = (pawnId, { reason }, userId) => onActivePawn(pawnId, async (pawn, paid, session) => {
  if (paid) throw new AppError(409, 'A pawn with payments cannot be cancelled');
  pawn.set({ status: 'cancelled', cancellation: { date: today(), reason, by: userId }, updatedBy: userId });
  await pawn.save({ session });
});
