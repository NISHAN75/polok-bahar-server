import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { balances, ledger, profitAndLoss } from '../utils/accounting.js';

const row = (date, kind, amount, more = {}) => ({ date, at: 0, kind, amount, account: 'cash', category: '', ...more });
const rows = [
  row('2026-11-30', 'opening', 100000),
  row('2026-12-01', 'pawnLoan', -50000, { book: 1 }),
  row('2026-12-02', 'pawnPayment', 52000, { book: 1, interest: 2000 }),
  row('2026-12-03', 'expense', -1000, { category: 'Rent' }),
  row('2026-12-04', 'transfer', -10000),
  row('2026-12-04', 'transfer', 10000, { account: 'bank' }),
];
const period = { from: '2026-12-01', to: '2026-12-31' };

describe('accounting', () => {
  it('keeps the total the same after a transfer', () => assert.deepEqual(balances(rows, '2026-12-31'), { cash: 91000, bank: 10000, total: 101000 }));
  it('starts a period from the earlier balance', () => {
    const result = ledger(rows, { ...period, account: 'cash' });
    assert.deepEqual([result.opening, result.closing, result.rows.at(-1).balance], [100000, 91000, 91000]);
  });
  it('counts only the interest of a pawn as profit', () => {
    const result = profitAndLoss(rows, [{ date: '2026-12-05', total: 30000, cost: 20000, unknownCost: 0 }], period);
    assert.equal(result.netProfit, 10000 + 2000 - 1000);
  });
});
