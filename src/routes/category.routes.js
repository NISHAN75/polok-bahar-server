import { Router } from 'express';
import * as controller from '../controllers/category.controller.js';
import { categoryImage } from '../controllers/image.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { validateCategory, validateId, validateStatus } from '../validators/category.validator.js';

const can = (action) => checkPermission(`categories:${action}`);
const router = Router();
router.use(authenticate);
router.get('/', can('view'), controller.list);
router.get('/:id', can('view'), validateId, controller.get);
router.post('/', can('create'), validateCategory(false), controller.create);
router.patch('/:id', can('update'), validateId, validateCategory(true), controller.update);
router.patch('/:id/status', can('update'), validateId, validateStatus, controller.update);
router.delete('/:id', can('delete'), validateId, controller.remove);
router.route('/:id/image')
  .put(can('update'), validateId, imageUpload, categoryImage)
  .delete(can('update'), validateId, categoryImage);
export default router;