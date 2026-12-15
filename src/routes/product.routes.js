import { Router } from 'express';
import * as items from '../controllers/item.controller.js';
import * as controller from '../controllers/product.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { validateStatus } from '../validators/category.validator.js';
import { validateNewItems } from '../validators/item.validator.js';
import { validateProductIds as ids, validateProduct } from '../validators/product.validator.js';

const can = (action) => checkPermission(`products:${action}`);
const router = Router();
router.use(authenticate);
router.get('/', can('view'), controller.list);
router.get('/:id', can('view'), ids, controller.get);
router.post('/', can('create'), validateProduct(false), controller.create);
router.patch('/:id', can('update'), ids, validateProduct(true), controller.update);
router.patch('/:id/status', can('update'), ids, validateStatus, controller.update);
router.delete('/:id', can('delete'), ids, controller.remove);
router.get('/:id/items', can('view'), ids, items.list);
router.post('/:id/items', can('create'), ids, validateNewItems, items.create);
router.post('/:id/images', can('update'), ids, imageUpload, controller.addImage);
router.route('/:id/images/:imageId')
  .put(can('update'), ids, imageUpload, controller.changeImage)
  .delete(can('update'), ids, controller.changeImage);
export default router;