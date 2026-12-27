// The Expenses menu. The same records as Accounting's expense entries, behind the expenses permission.
import { Router } from 'express';
import * as controller from '../controllers/accounting.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { validateCancelEntry, validateEntry, validateRange } from '../validators/accounting.validator.js';
import { validateProductIds as ids } from '../validators/product.validator.js';

const view = checkPermission('expenses:view');
const manage = checkPermission('expenses:manage');
// The type is fixed here, so this permission can never read or write any other kind of entry.
const onlyExpense = (req, res, next) => { res.locals.type = 'expense'; next(); };
const list = (req, res, next) => { res.locals.query.type = 'expense'; next(); };
const body = (req, res, next) => { req.body = { ...req.body, type: 'expense' }; next(); };

const router = Router();
router.use(authenticate, onlyExpense);
router.get('/', view, validateRange, list, controller.entries);
router.post('/', manage, body, validateEntry, controller.create);
router.post('/:id/cancel', manage, ids, validateCancelEntry, controller.cancel);
export default router;
