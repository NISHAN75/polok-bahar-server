import mongoose from 'mongoose';
import { Product } from '../models/Product.js';
import { ProductItem } from '../models/ProductItem.js';
import { StockMovement } from '../models/StockMovement.js';
import { AVAILABLE, statusMovement } from '../utils/stock.js';
import { recordMovements } from './inventory.service.js';

export async function backfill() {
  let added = 0;
  let orphans = 0;
  for await (const item of ProductItem.find().cursor()) {
    if (await StockMovement.exists({ item: item._id })) continue;
    if (!await Product.exists({ _id: item.product })) { orphans += 1; continue; }
    const entries = [{ item, type: 'IN', toStatus: AVAILABLE, change: item.netPoints, note: 'Opening stock', createdAt: item.createdAt }];
    if (item.status !== AVAILABLE) {
      entries.push({ item, ...statusMovement(AVAILABLE, item.status, item.netPoints), fromStatus: AVAILABLE, toStatus: item.status, note: 'Opening stock' });
    }
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(() => recordMovements(entries, item.createdBy, session));
    } finally {
      await session.endSession();
    }
    added += 1;
  }
  return { added, orphans };
}