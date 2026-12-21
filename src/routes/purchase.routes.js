import { Router } from 'express';
import * as c from '../controllers/purchase.controller.js';
import { authenticate, authorize, checkPermission } from '../middleware/auth.middleware.js';
import { validateProductIds as ids } from '../validators/product.validator.js';
import { validateListQuery, validatePurchase, validateReason } from '../validators/purchase.validator.js';

const view = checkPermission('purchases:view');
const manage = [checkPermission('purchases:manage'), authorize('owner', 'admin', 'manager')];
const router = Router();
router.use(authenticate);
router.get('/', view, validateListQuery, c.list);
router.post('/', manage, validatePurchase, c.create);
router.get('/:id', view, ids, c.get);
router.patch('/:id', manage, ids, validatePurchase, c.update);
router.post('/:id/confirm', manage, ids, c.confirm);
router.post('/:id/cancel', manage, ids, validateReason, c.cancel);
export default router;
