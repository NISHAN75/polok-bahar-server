import { Router } from 'express';
import { permissionsFor } from '../config/permissions.js';
import { authenticate, checkPermission } from '../middleware/auth.middleware.js';
import * as service from '../services/dashboard.service.js';
import { AppError } from '../utils/AppError.js';

// Allows only the listed query fields and values.
const query = (field, values, fallback) => (req, res, next) => {
  if (Object.keys(req.query).some((key) => key !== field)) throw new AppError(400, 'Unexpected field');
  const value = field ? req.query[field] ?? fallback : undefined;
  if (field && !values.includes(value)) throw new AppError(400, `Invalid ${field}`);
  res.locals.value = value;
  next();
};
const canOf = (req) => {
  const list = permissionsFor(req.user);
  return (permission) => list.includes(permission);
};
const send = (res, data) => res.json({ success: true, data });
const period = query('period', service.PERIODS, 'today');

const router = Router();
router.use(authenticate, checkPermission('dashboard:view'));
router.get('/overview', period, async (req, res) => send(res, await service.overview(canOf(req), res.locals.value)));
router.get('/sales-trend', checkPermission('sales:reports'), query('range', service.TRENDS, '7d'), async (req, res) => send(res, await service.salesTrend(res.locals.value)));
router.get('/category-sales', checkPermission('sales:reports'), period, async (req, res) => send(res, await service.categorySales(res.locals.value)));
router.get('/inventory-summary', checkPermission('inventory:view'), query(), async (req, res) => send(res, await service.inventorySummary()));
router.get('/recent-activities', query(), async (req, res) => send(res, await service.recentActivities(canOf(req))));
export default router;
