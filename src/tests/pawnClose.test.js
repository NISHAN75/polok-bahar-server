// Settlement amount, duplicate-return checks and request checks. Pure: no database needed, so these always run.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planReturn, settlementDue } from '../utils/pawnClose.js';
import { buildLedger } from '../utils/pawnInterest.js';
import { validateReturn, validateSettle } from '../validators/pawnSettlement.validator.js';

const taka = (n) => Math.round(n * 100);
const base = { principal: taka(5000), rateBp: 200, pawnDate: '2026-12-30' };
const run = (validate, body) => { const req = { body }; validate(req, {}, () => {}); return req.body; };
const id = (n) => String(n).repeat(24);

describe('settlement amount', () => {
  it('is principal plus 30 days of interest with no payments', () => {
    assert.deepEqual(settlementDue({ ...base, payments: [], date: '2027-01-29' }), { principal: taka(5000), interest: taka(100), total: taka(5100) });
  });
  it('counts only what is still owed after partial payments', () => {
    const payments = [{ id: 'a', date: '2027-01-29', amount: taka(3000) }];
    const due = settlementDue({ ...base, payments, date: '2027-02-13' }); // 15 more days on 2,100
    assert.deepEqual([due.principal, due.interest, due.total], [taka(2100), taka(21), taka(2121)]);
  });
  it('paying that amount leaves nothing owed', () => {
    const payments = [{ id: 'a', date: '2027-01-29', amount: taka(3000) }];
    const due = settlementDue({ ...base, payments, date: '2027-02-13' });
    const closed = buildLedger({ ...base, asOf: '2027-02-13', payments: [...payments, { id: 'final', date: '2027-02-13', amount: due.total }] });
    assert.equal(closed.summary.totalOutstanding, 0);
  });
  it('is zero when everything was already paid that day', () => {
    const payments = [{ id: 'a', date: '2027-01-29', amount: taka(5100) }];
    assert.equal(settlementDue({ ...base, payments, date: '2027-01-29' }).total, 0);
  });
  it('rejects a date before the pawn or before the last payment', () => {
    assert.throws(() => settlementDue({ ...base, payments: [], date: '2026-12-29' }), /before/);
    assert.throws(() => settlementDue({ ...base, payments: [{ id: 'a', date: '2027-01-29', amount: 100 }], date: '2027-01-10' }), /before/);
  });
});

describe('gold return', () => {
  const items = [{ _id: id(1) }, { _id: id(2) }];
  it('returning some items keeps the pawn open, returning the last ones completes it', () => {
    assert.equal(planReturn({ items, returnedIds: new Set(), requestedIds: [id(1)] }).allReturned, false);
    assert.equal(planReturn({ items, returnedIds: new Set([id(1)]), requestedIds: [id(2)] }).allReturned, true);
    assert.equal(planReturn({ items, returnedIds: new Set(), requestedIds: [id(1), id(2)] }).allReturned, true);
  });
  it('rejects nothing selected, duplicates, strangers and items already returned', () => {
    assert.throws(() => planReturn({ items, returnedIds: new Set(), requestedIds: [] }), /Select/);
    assert.throws(() => planReturn({ items, returnedIds: new Set(), requestedIds: [id(1), id(1)] }), /twice/);
    assert.throws(() => planReturn({ items, returnedIds: new Set(), requestedIds: [id(9)] }), /does not belong/);
    assert.throws(() => planReturn({ items, returnedIds: new Set([id(1)]), requestedIds: [id(1)] }), /already been returned/);
  });
});

describe('request checks', () => {
  it('settle accepts nothing, or a date and note', () => {
    assert.deepEqual(run(validateSettle, undefined), { date: undefined, note: '' });
    assert.deepEqual(run(validateSettle, { date: '2027-01-29', note: ' ok ' }), { date: '2027-01-29', note: 'ok' });
    assert.throws(() => run(validateSettle, { amount: 5 }), /Unexpected/);
  });
  it('return needs a date and 1 to 20 valid item ids', () => {
    assert.equal(run(validateReturn, { date: '2027-02-01', itemIds: [id(1)] }).itemIds.length, 1);
    for (const itemIds of [[], ['x'], undefined]) assert.throws(() => run(validateReturn, { date: '2027-02-01', itemIds }), /Select/);
    assert.throws(() => run(validateReturn, { date: 'bad', itemIds: [id(1)] }), /date/i);
  });
});