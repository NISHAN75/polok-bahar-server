import { Router } from 'express';
import * as controller from '../controllers/item.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { validateItemChange, validateItemStatus } from '../validators/item.validator.js';
import { validateProductIds as ids } from '../validators/product.validator.js';

const can = (action) => checkPermission(`products:${action}`);
const router = Router();
router.use(authenticate);
router.get('/', can('view'), controller.listAll);
router.get('/:id', can('view'), ids, controller.get);
router.patch('/:id', can('update'), ids, validateItemChange, controller.update);
router.patch('/:id/status', checkPermission('inventory:manage'), ids, validateItemStatus, controller.changeStatus);
router.delete('/:id', can('delete'), ids, controller.remove);
export default router;