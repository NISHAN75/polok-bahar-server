// Pawn payment models and permission. Checks the rules in memory: no database needed, so these always run.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { permissionsFor } from '../config/permissions.js';
import { Pawn } from '../models/Pawn.js';
import { PawnPayment } from '../models/PawnPayment.js';
import { PawnPaymentEdit } from '../models/PawnPaymentEdit.js';
import { validatePawn } from '../validators/pawn.validator.js';

const id = 'a'.repeat(24);
const payment = (over = {}) => new PawnPayment({ pawn: id, receiptNo: 'RC-2026-000001', date: '2027-01-29', amount: 3000, createdBy: id, ...over });
const run = (body) => { const req = { body }; validatePawn(req, {}, () => {}); return req.body; };
const pawnBody = { customerId: id, pawnDate: '2026-12-30', loanAmount: 5000, items: [{ name: 'Ring', weight: { ana: 2 } }] };

describe('payment model', () => {
  it('accepts a normal payment', () => assert.equal(payment().validateSync(), undefined));
  it('rejects zero, negative and part-paisa amounts', () => {
    for (const amount of [0, -1, 10.005]) assert.ok(payment({ amount }).validateSync().errors.amount);
  });
  it('needs a receipt number and a valid date', () => {
    assert.ok(payment({ receiptNo: undefined }).validateSync().errors.receiptNo);
    assert.ok(payment({ date: '29/01/2027' }).validateSync().errors.date);
  });
  it('cannot change the receipt number or the pawn after saving', () => {
    assert.equal(PawnPayment.schema.path('receiptNo').options.immutable, true);
    assert.equal(PawnPayment.schema.path('pawn').options.immutable, true);
  });
});

describe('edit history', () => {
  it('keeps old value, new value, who and when, and cannot be changed', () => {
    const row = new PawnPaymentEdit({ payment: id, pawn: id, field: 'amount', oldValue: '3000.00', newValue: '3500.00', editedBy: id });
    assert.equal(row.validateSync(), undefined);
    for (const key of ['field', 'oldValue', 'newValue', 'editedBy', 'payment']) assert.equal(PawnPaymentEdit.schema.path(key).options.immutable, true);
    assert.ok(new PawnPaymentEdit({ payment: id, pawn: id, field: 'note', oldValue: 'a', newValue: 'b', editedBy: id }).validateSync().errors.field);
  });
});

describe('interest rate on a pawn', () => {
  it('is 2% a month unless another rate is given', () => {
    assert.equal(run(pawnBody).interestRateBp, 400);
    assert.equal(run({ ...pawnBody, interestRate: 2.5 }).interestRateBp, 250);
    assert.equal(new Pawn({}).interestRateBp, 200);
  });
  it('rejects a bad rate', () => {
    for (const interestRate of [-1, 101, 2.555, '2']) assert.throws(() => run({ ...pawnBody, interestRate }));
  });
});

describe('who can edit a payment', () => {
  it('owner, admin and manager can; a pawn clerk cannot unless the admin grants it', () => {
    for (const role of ['owner', 'admin', 'manager']) assert.ok(permissionsFor({ role }).includes('pawn:editPayment'), role);
    assert.ok(!permissionsFor({ role: 'pawn' }).includes('pawn:editPayment'));
    assert.ok(permissionsFor({ role: 'pawn', permissions: ['pawn:editPayment'] }).includes('pawn:editPayment'));
  });
  it('recording a payment still uses pawn:manage', () => assert.ok(permissionsFor({ role: 'pawn' }).includes('pawn:manage')));
});