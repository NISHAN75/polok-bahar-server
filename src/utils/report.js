import { toPaisa } from './pricing.js';

export const grams = (points) => Number((points * 0.01215).toFixed(5));
export const sumMoney = (rows, key) => rows.reduce((total, row) => total + toPaisa(row[key]), 0) / 100;

// Unsold pieces grouped by product and purity.
export function groupStock(items) {
  const groups = new Map();
  for (const item of items) {
    const key = `${item.product?._id}-${item.purity}`;
    const group = groups.get(key) ?? { product: item.product?.nameEn ?? '-', sku: item.product?.sku ?? '-', metal: item.metal === 'silver' ? 'Silver' : 'Gold', purity: item.purity, pieces: 0, points: 0 };
    group.pieces += 1;
    group.points += item.netPoints;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.sku.localeCompare(b.sku)).map(({ points, ...g }) => ({ ...g, grams: grams(points), points }));
}
