import { Router } from 'express';
import * as controller from '../controllers/sales.controller.js';
import { authenticate, authorize, checkPermission } from '../middleware/auth.middleware.js';
import * as reports from '../services/salesReport.service.js';
import { validateProductIds as ids } from '../validators/product.validator.js';
import { validateCancel, validateNewSale, validatePosQuery, validateSalesQuery } from '../validators/sales.validator.js';
import { validateReportQuery } from '../validators/salesReport.validator.js';

const can = (action) => checkPermission(`sales:${action}`);
const router = Router();
router.use(authenticate);
// "pos/items" is declared before "/:id" so it is never read as an invoice id.
router.get('/pos/items', can('create'), validatePosQuery, controller.posItems);
// Read-only reports, also before "/:id".
for (const name of ['overview', 'daily', 'monthly', 'products', 'categories', 'purities', 'cancelled']) {
  router.get(`/reports/${name}`, can('reports'), validateReportQuery, async (req, res) => {
    const result = await reports[name](res.locals.query);
    res.json(name === 'overview' ? { success: true, data: result } : { success: true, ...result });
  });
}
router.get('/', can('view'), validateSalesQuery, controller.list);
router.post('/', can('create'), validateNewSale, controller.create);
router.get('/:id', can('view'), ids, controller.get);
// Cancelling needs the permission AND an Owner, Admin or Manager role: an extra grant on another role is not enough.
router.post('/:id/cancel', can('cancel'), authorize('owner', 'admin', 'manager'), ids, validateCancel, controller.cancel);
export default router;