import { AppError } from './AppError.js';

const grams = (points) => `${Number((points * 0.01215).toFixed(5))} g`;

// Works out what an edit changes. Pure: no database.
// When money is locked (a payment or a balance correction exists), only item names, descriptions and notes may change.
export function planEdit(pawn, data, moneyLocked) {
  const changes = [];
  const note = (label, from, to) => { if (from !== to) changes.push(`${label}: ${from || '-'} → ${to || '-'}`); };
  const lock = (different) => {
    if (moneyLocked && different) throw new AppError(409, 'After a payment or correction, only item names, descriptions and notes can be changed');
  };

  const oldRate = pawn.interestRateBp / 100;
  const newRate = data.interestRateBp / 100;
  lock(data.pawnDate !== pawn.pawnDate || data.loanAmount !== pawn.loanAmount || data.interestRateBp !== pawn.interestRateBp);
  note('Pawn date', pawn.pawnDate, data.pawnDate);
  note('Loan amount', pawn.loanAmount, data.loanAmount);
  note('Interest rate (%)', oldRate, newRate);
  note('Notes', pawn.notes, data.notes);

  const old = new Map(pawn.items.map((item) => [String(item._id), item]));
  const items = data.items.map((next) => {
    if (!next._id) {
      lock(true);
      changes.push(`Item added: ${next.name}, ${grams(next.points)}`);
      return next;
    }
    const item = old.get(String(next._id));
    if (!item) throw new AppError(400, 'Item not found');
    old.delete(String(next._id));
    const metal = item.metal ?? 'gold';
    lock(next.points !== item.points || next.purity !== item.purity || (next.metal ?? 'gold') !== metal);
    note(`${item.name}: metal`, metal, next.metal ?? 'gold');
    note(`${item.name}: name`, item.name, next.name);
    note(`${item.name}: description`, item.description, next.description);
    note(`${item.name}: purity`, item.purity, next.purity);
    note(`${item.name}: weight`, grams(item.points), grams(next.points));
    return { ...next, image: item.image, imagePublicId: item.imagePublicId };
  });
  for (const item of old.values()) {
    lock(true);
    changes.push(`Item removed: ${item.name}, ${grams(item.points)}`);
  }

  const set = { pawnDate: data.pawnDate, loanAmount: data.loanAmount, interestRateBp: data.interestRateBp, notes: data.notes, items };
  return { set, changes };
}
