import { Router } from 'express';
import { supplierImage } from '../controllers/image.controller.js';
import * as c from '../controllers/purchase.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { validateProductIds as ids } from '../validators/product.validator.js';
import { validateListQuery, validateSupplier } from '../validators/purchase.validator.js';

const router = Router();
router.use(authenticate);
router.get('/', checkPermission('suppliers:view'), validateListQuery, c.suppliers);
router.post('/', checkPermission('suppliers:manage'), validateSupplier(false), c.addSupplier);
router.get('/:id', checkPermission('suppliers:view'), ids, c.supplier);
router.patch('/:id', checkPermission('suppliers:manage'), ids, validateSupplier(true), c.editSupplier);
router.route('/:id/image')
  .put(checkPermission('suppliers:manage'), ids, imageUpload, supplierImage)
  .delete(checkPermission('suppliers:manage'), ids, supplierImage);
export default router;
