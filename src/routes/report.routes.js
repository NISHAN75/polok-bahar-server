import { Router } from 'express';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import { getReport, REPORT_TYPES } from '../services/report.service.js';
import { AppError } from '../utils/AppError.js';
import { validateRange } from '../validators/accounting.validator.js';

const router = Router();
router.use(authenticate);
router.get('/:type', checkPermission('reports:view'), (req, res, next) => {
  if (!REPORT_TYPES.includes(req.params.type)) throw new AppError(404, 'Report not found');
  // validateRange reads "type" as an entry type, so it must not arrive in the query.
  if (req.query.type !== undefined) throw new AppError(400, 'Unexpected field');
  next();
}, validateRange, async (req, res) => {
  res.json({ success: true, data: await getReport({ ...res.locals.query, type: req.params.type }) });
});
export default router;
