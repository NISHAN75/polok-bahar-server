import { Router } from 'express';
import * as controller from '../controllers/inventory.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';

const router = Router();
router.use(authenticate, checkPermission('inventory:view'));
router.get('/summary', controller.summary);
router.get('/movements', controller.movements);
export default router;