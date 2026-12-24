// Pawn interest rules. Pure maths: no database needed, so these always run.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildLedger, daysBetween, interestPaisa, rateToBp } from '../utils/pawnInterest.js';

const taka = (n) => Math.round(n * 100);
const base = { principal: taka(5000), rateBp: rateToBp(2), pawnDate: '2026-12-30' };

describe('interest', () => {
  it('2% a month on 5,000 is 100 taka for 30 days and 50 taka for 15 days', () => {
    assert.equal(interestPaisa(taka(5000), 200, 30), taka(100));
    assert.equal(interestPaisa(taka(5000), 200, 15), taka(50));
    assert.equal(interestPaisa(taka(5000), 200, 0), 0);
  });
  it('rounds half up to the paisa', () => assert.equal(interestPaisa(75, 200, 30), 2));
  it('counts calendar days', () => assert.equal(daysBetween('2026-12-30', '2027-01-29'), 30));
  it('stays exact for a very large loan', () => assert.equal(interestPaisa(10 ** 13, 200, 3650), Math.round((10 ** 13 * 2 * 3650) / (100 * 30))));
  it('validates the rate', () => {
    assert.equal(rateToBp(2.5), 250);
    for (const bad of [-1, 101, 2.555, NaN, '2']) assert.throws(() => rateToBp(bad));
  });
});

describe('partial payments', () => {
  it('pays interest first, then reduces the principal', () => {
    const { rows, summary } = buildLedger({ ...base, payments: [{ id: 'a', date: '2027-01-29', amount: taka(3000) }] });
    assert.deepEqual([rows[0].interestPaid, rows[0].principalPaid, rows[0].principalAfter], [taka(100), taka(2900), taka(2100)]);
    assert.equal(summary.totalOutstanding, taka(2100));
  });
  it('charges the next period on the reduced principal', () => {
    const { rows } = buildLedger({ ...base, payments: [{ id: 'a', date: '2027-01-29', amount: taka(3000) }, { id: 'b', date: '2027-02-13', amount: taka(100) }] });
    assert.equal(rows[1].interestAccrued, taka(21)); // 2,100 x 2% x 15/30
    assert.deepEqual([rows[1].interestPaid, rows[1].principalPaid, rows[1].principalAfter], [taka(21), taka(79), taka(2021)]);
  });
  it('carries unpaid interest forward without charging interest on it', () => {
    const { rows, summary } = buildLedger({ ...base, asOf: '2027-02-28', payments: [{ id: 'a', date: '2027-01-29', amount: taka(40) }] });
    assert.deepEqual([rows[0].interestPaid, rows[0].principalPaid, rows[0].interestDueAfter], [taka(40), 0, taka(60)]);
    assert.equal(summary.unpaidInterest, taka(60) + taka(100)); // 60 carried + 30 more days on the full 5,000
  });
  it('does not depend on the order the payments are listed in', () => {
    const list = [{ id: 'a', date: '2027-01-29', amount: taka(3000) }, { id: 'b', date: '2027-02-13', amount: taka(100) }];
    assert.deepEqual(buildLedger({ ...base, payments: list }).rows, buildLedger({ ...base, payments: [...list].reverse() }).rows);
  });
  it('re-splits later payments when an earlier date is corrected', () => {
    const edited = buildLedger({ ...base, payments: [{ id: 'a', date: '2027-01-14', amount: taka(3000) }, { id: 'b', date: '2027-02-13', amount: taka(100) }] });
    assert.equal(edited.rows[0].interestPaid, taka(50));
    assert.equal(edited.rows[0].principalAfter, taka(2050));
  });
  it('shows the balance as of a date', () => {
    const { summary } = buildLedger({ ...base, asOf: '2027-01-29', payments: [] });
    assert.deepEqual([summary.principalOutstanding, summary.unpaidInterest, summary.totalOutstanding], [taka(5000), taka(100), taka(5100)]);
  });
  it('allows paying exactly everything, and rejects more', () => {
    const ok = buildLedger({ ...base, payments: [{ id: 'a', date: '2027-01-29', amount: taka(5100) }] });
    assert.equal(ok.summary.totalOutstanding, 0);
    assert.throws(() => buildLedger({ ...base, payments: [{ id: 'a', date: '2027-01-29', amount: taka(5100) + 1 }] }), /more than/);
  });
  it('rejects a date before the pawn date and a bad amount', () => {
    assert.throws(() => buildLedger({ ...base, payments: [{ id: 'a', date: '2026-12-29', amount: 100 }] }), /before the pawn/);
    for (const amount of [0, -5, 1.5]) assert.throws(() => buildLedger({ ...base, payments: [{ id: 'a', date: '2027-01-02', amount }] }), /Invalid payment/);
  });
});