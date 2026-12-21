import { Router } from 'express';
import * as controller from '../controllers/customer.controller.js';
import { customerPhoto } from '../controllers/image.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { validateCustomer, validateCustomerQuery } from '../validators/customer.validator.js';
import { validateProductIds as ids } from '../validators/product.validator.js';

const view = checkPermission('customers:view');
const manage = checkPermission('customers:manage');
const router = Router();
router.use(authenticate);
router.get('/', view, validateCustomerQuery, controller.list);
router.post('/', manage, validateCustomer(false), controller.create);
router.get('/:id', view, ids, controller.get);
router.get('/:id/sales', view, checkPermission('sales:view'), ids, validateCustomerQuery, controller.sales);
// There is no delete route: a customer is deactivated with { isActive: false }.
router.patch('/:id', manage, ids, validateCustomer(true), controller.update);
router.route('/:id/photo')
  .put(manage, ids, imageUpload, customerPhoto)
  .delete(manage, ids, customerPhoto);
export default router;