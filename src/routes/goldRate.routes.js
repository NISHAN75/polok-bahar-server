import { Router } from 'express';
import * as controller from '../controllers/goldRate.controller.js';
import { authenticate, authorize, checkPermission } from '../middleware/auth.middleware.js';
import { validateGoldRate } from '../validators/goldRate.validator.js';

const router = Router();
router.use(authenticate);
router.get('/', checkPermission('goldRate:view'), controller.list);
router.get('/current', checkPermission('goldRate:view'), controller.current);
router.post('/', authorize('owner', 'admin'), validateGoldRate, controller.create);
export default router;