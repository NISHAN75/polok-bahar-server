import { Router } from 'express';
import * as controller from '../controllers/accounting.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { validateCancelEntry, validateEntry, validateRange } from '../validators/accounting.validator.js';
import { validateProductIds as ids } from '../validators/product.validator.js';

const view = checkPermission('accounting:view');
const manage = checkPermission('accounting:manage');
const router = Router();
router.use(authenticate);
router.get('/report', view, validateRange, controller.report);
router.get('/entries', view, validateRange, controller.entries);
router.post('/entries', manage, validateEntry, controller.create);
router.post('/entries/:id/cancel', manage, ids, validateCancelEntry, controller.cancel);
export default router;
