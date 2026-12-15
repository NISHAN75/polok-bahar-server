import { Router } from 'express';
import { avatar } from '../controllers/image.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';

const router = Router();
router.use(authenticate);
router.route('/me/avatar').put(imageUpload, avatar).delete(avatar);
router.route('/:id/avatar').all(checkPermission('employees:manage')).put(imageUpload, avatar).delete(avatar);
export default router;