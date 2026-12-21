import { Router } from 'express';
import authRoutes from './auth.routes.js';
import categoryRoutes from './category.routes.js';
import goldRateRoutes from './goldRate.routes.js';
import healthRoutes from './health.routes.js';
import inventoryRoutes from './inventory.routes.js';
import itemRoutes from './item.routes.js';
import productRoutes from './product.routes.js';
import salesRoutes from './sales.routes.js'; // <-- NEW
import userRoutes from './user.routes.js';
const router = Router();
router.use('/gold-rates', goldRateRoutes);
router.use('/products', productRoutes);
router.use('/items', itemRoutes);
router.use('/inventory', inventoryRoutes);
router.use('/sales', salesRoutes);                         // <-- NEW
router.use('/users', userRoutes);
router.use('/categories', categoryRoutes);
router.use('/auth', authRoutes);
router.use('/health', healthRoutes);
export default router;