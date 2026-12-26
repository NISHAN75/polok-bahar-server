import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planEdit } from '../utils/pawnEdit.js';

const ring = { _id: 'a', name: 'Ring', description: '', purity: '22K', points: 100, image: 'x', imagePublicId: 'y' };
const pawn = { pawnDate: '2026-12-01', loanAmount: 5000, interestRateBp: 400, notes: '', items: [ring] };
const same = { ...pawn, items: [{ _id: 'a', name: 'Ring', description: '', purity: '22K', points: 100 }] };

describe('pawn edit', () => {
  it('finds no change in the same data', () => assert.deepEqual(planEdit(pawn, same, false).changes, []));
  it('records a change and keeps the item photo', () => {
    const { set, changes } = planEdit(pawn, { ...same, loanAmount: 6000 }, false);
    assert.equal(changes.length, 1);
    assert.equal(set.items[0].image, 'x');
  });
  it('allows only names and notes after a payment', () => {
    assert.equal(planEdit(pawn, { ...same, notes: 'ok' }, true).changes.length, 1);
    assert.throws(() => planEdit(pawn, { ...same, loanAmount: 6000 }, true));
    assert.throws(() => planEdit(pawn, { ...same, items: [{ ...same.items[0], points: 90 }] }, true));
    assert.throws(() => planEdit(pawn, { ...same, items: [{ name: 'New', points: 5 }] }, true));
  });
});
