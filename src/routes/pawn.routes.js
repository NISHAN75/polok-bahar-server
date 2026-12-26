import { Router } from 'express';
import * as controller from '../controllers/pawn.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { validateCancel, validatePawn, validatePawnEdit, validatePawnQuery } from '../validators/pawn.validator.js';
import { validateAdjustment } from '../validators/pawnAdjustment.validator.js';
import { validatePayment, validatePaymentEdit } from '../validators/pawnPayment.validator.js';
import { validateReturn, validateSettle, validateSettlementQuery } from '../validators/pawnSettlement.validator.js';
import { validateProductIds as ids } from '../validators/product.validator.js';

const view = checkPermission('pawn:view');
const manage = checkPermission('pawn:manage');
const editPayment = checkPermission('pawn:editPayment');
const router = Router();
router.use(authenticate);
router.get('/', view, validatePawnQuery, controller.list);
router.post('/', manage, validatePawn, controller.create);
// Must stay above '/:id', or "statements" would be read as a pawn id.
router.get('/statements', view, validatePawnQuery, controller.statements);
router.get('/:id', view, ids, controller.get);
// Correcting or cancelling a pawn entry. Same permission as correcting a payment.
router.patch('/:id', view, editPayment, ids, validatePawnEdit, controller.edit);
router.post('/:id/cancel', view, editPayment, ids, validateCancel, controller.cancel);
router.put('/:id/items/:itemId/image', manage, ids, imageUpload, controller.itemImage);

// Payments. Anyone who can manage pawns can receive a payment; correcting one needs pawn:editPayment.
router.get('/:id/ledger', view, ids, controller.ledger);
router.post('/:id/payments', manage, ids, validatePayment, controller.addPayment);
router.get('/:id/payments/:paymentId', view, ids, controller.getPayment);
router.patch('/:id/payments/:paymentId', view, editPayment, ids, validatePaymentEdit, controller.editPayment);
// Correcting the outstanding principal or the rate. Same permission as correcting a payment.
router.post('/:id/adjustments', view, editPayment, ids, validateAdjustment, controller.addAdjustment);

// Closing the loan, then handing the gold back. Both need pawn:manage.
router.get('/:id/settlement', view, ids, validateSettlementQuery, controller.settlementQuote);
router.post('/:id/settle', manage, ids, validateSettle, controller.settle);
router.get('/:id/returns', view, ids, controller.returns);
router.post('/:id/returns', manage, ids, validateReturn, controller.returnGold);
export default router;