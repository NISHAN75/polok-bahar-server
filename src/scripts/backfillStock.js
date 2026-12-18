// One time: creates history for pieces added before stock history existed. Safe to run again.
import mongoose from 'mongoose';
import '../config/dns.js';
import { env } from '../config/env.js';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { StockMovement } from '../models/StockMovement.js';
import { backfill } from '../services/backfill.service.js';

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([Product.init(), ProductItem.init(), StockMovement.init()]);
  const { added, orphans } = await backfill();
  console.log(`Stock history created for ${added} item(s).`);
  if (orphans) console.log(`Skipped ${orphans} item(s) whose product no longer exists.`);
} catch (error) {
  console.error(`Backfill failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}