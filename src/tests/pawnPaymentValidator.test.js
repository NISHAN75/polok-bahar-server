// Payment request checks. Pure: no database needed, so these always run.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validatePayment, validatePaymentEdit } from '../validators/pawnPayment.validator.js';

const run = (validate, body) => { const req = { body }; validate(req, {}, () => {}); return req.body; };

describe('receive a payment', () => {
  it('accepts date and amount', () => assert.deepEqual(run(validatePayment, { date: '2027-01-29', amount: 3000, note: ' cash ' }), { date: '2027-01-29', amount: 3000, note: 'cash' }));
  it('rejects bad amounts', () => {
    for (const amount of [0, -5, 10.005, '100', NaN, undefined]) assert.throws(() => run(validatePayment, { date: '2027-01-29', amount }), /amount/i);
  });
  it('rejects bad dates and unknown fields', () => {
    for (const date of ['29/01/2027', '2027-02-30', undefined]) assert.throws(() => run(validatePayment, { date, amount: 10 }), /date/i);
    assert.throws(() => run(validatePayment, { date: '2027-01-29', amount: 10, receiptNo: 'RC-1' }), /Unexpected/);
  });
});

describe('correct a payment', () => {
  it('accepts an amount, a date, or both, with a reason', () => {
    assert.deepEqual(run(validatePaymentEdit, { amount: 3500, reason: 'typo' }), { date: undefined, amount: 3500, reason: 'typo' });
    assert.equal(run(validatePaymentEdit, { date: '2027-01-30' }).date, '2027-01-30');
  });
  it('needs something to change and cannot touch the receipt number', () => {
    assert.throws(() => run(validatePaymentEdit, { reason: 'x' }), /Nothing/);
    assert.throws(() => run(validatePaymentEdit, { amount: 5, receiptNo: 'RC-1' }), /Unexpected/);
  });
});