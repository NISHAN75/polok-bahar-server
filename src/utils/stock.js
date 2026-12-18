export const AVAILABLE = 'in_stock';
export const SETTABLE_STATUSES = [AVAILABLE, 'sold', 'damaged', 'lost'];

// What a status change means for the stock, and its effect on available weight.
export function statusMovement(from, to, points) {
  if (from !== AVAILABLE && to === AVAILABLE) return { type: 'IN', change: points };
  if (from === AVAILABLE && to !== AVAILABLE) return { type: 'OUT', change: -points };
  return { type: 'CHANGE', change: 0 };
}