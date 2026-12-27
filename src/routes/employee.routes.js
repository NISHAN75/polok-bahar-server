import { Router } from 'express';
import * as c from '../controllers/employee.controller.js';
import { employeePhoto } from '../controllers/image.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { validateEmployee, validateEmployeeQuery, validateOption, validateStatus, validateUserLink } from '../validators/employee.validator.js';
import { validateProductIds as ids } from '../validators/product.validator.js';

const view = checkPermission('employees:view');
const create = checkPermission('employees:create');
const edit = checkPermission('employees:edit');
const manage = checkPermission('employees:manage');

const router = Router();
router.use(authenticate);
// Fixed paths come before "/:id".
router.get('/options', view, c.options);
router.post('/options', manage, validateOption(false), c.addOption);
router.patch('/options/:id', manage, ids, validateOption(true), c.editOption);
router.get('/users', manage, c.users);
router.get('/', view, validateEmployeeQuery, c.list);
router.post('/', create, validateEmployee(false), c.create);
router.get('/:id', view, ids, c.get);
router.patch('/:id', edit, ids, validateEmployee(true), c.update);
router.patch('/:id/status', manage, ids, validateStatus, c.status);
router.patch('/:id/user', manage, ids, validateUserLink, c.link);
router.route('/:id/photo')
  .put(edit, ids, imageUpload, employeePhoto)
  .delete(edit, ids, employeePhoto);
export default router;
