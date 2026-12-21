import { Router } from 'express';
import * as controller from '../controllers/pawn.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { validatePawn, validatePawnQuery } from '../validators/pawn.validator.js';
import { validateProductIds as ids } from '../validators/product.validator.js';

const view = checkPermission('pawn:view');
const manage = checkPermission('pawn:manage');
const router = Router();
router.use(authenticate);
router.get('/', view, validatePawnQuery, controller.list);
router.post('/', manage, validatePawn, controller.create);
router.get('/:id', view, ids, controller.get);
router.put('/:id/items/:itemId/image', manage, ids, imageUpload, controller.itemImage);
export default router;