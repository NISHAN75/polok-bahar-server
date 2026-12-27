import { Router } from 'express';
import { shopLogo } from '../controllers/image.controller.js';
import * as c from '../controllers/settings.controller.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { imageUpload } from '../middleware/upload.middleware.js';
import { SECTION_NAMES, validateSettings } from '../validators/settings.validator.js';

const manage = checkPermission('settings:manage');
const router = Router();
router.use(authenticate);
router.get('/app', c.app); // any signed-in user
router.get('/', checkPermission('settings:view'), c.get);
for (const section of SECTION_NAMES) router.patch(`/${section}`, manage, validateSettings(section), c.update(section));
router.route('/logo')
  .put(manage, imageUpload, c.prepare, shopLogo)
  .delete(manage, c.prepare, shopLogo);
export default router;
