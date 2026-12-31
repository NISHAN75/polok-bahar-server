// The one weight utility for the whole ERP. A weight is stored as whole POINTS.
// 1 vori = 16 ana = 96 roti = 960 points = 11.664 g, so 1 point = 0.01215 g exactly.
// Integer maths only: no floating-point drift and no repeated rounding.
export const POINTS = { vori: 960, ana: 60, roti: 10, point: 1 };
const LIMITS = { vori: 1000, ana: 15, roti: 5, point: 9 };
export const MAX_POINTS = 1000 * 960;
const UNITS_PER_POINT = 1215; // one unit = 0.00001 g
const UNITS_PER_GRAM = 100000;

// { vori, ana, roti, point } to points, or null when any part is not a whole number in range.
export function toPoints(weight = {}) {
  let total = 0;
  for (const [unit, size] of Object.entries(POINTS)) {
    const value = weight[unit] ?? 0;
    if (!Number.isInteger(value) || value < 0 || value > LIMITS[unit]) return null;
    total += value * size;
  }
  return total <= MAX_POINTS ? total : null;
}

export function fromPoints(points) {
  const vori = Math.floor(points / 960);
  const ana = Math.floor((points % 960) / 60);
  const roti = Math.floor((points % 60) / 10);
  return { vori, ana, roti, point: points % 10 };
}

// Exact gram text with up to 5 decimals, e.g. 2195 points -> "26.66925".
export function gramsText(points) {
  const units = points * UNITS_PER_POINT;
  const fraction = String(units % UNITS_PER_GRAM).padStart(5, '0').replace(/0+$/, '').padEnd(2, '0');
  return `${Math.floor(units / UNITS_PER_GRAM)}.${fraction}`;
}

export const part = (points) => ({ ...fromPoints(points), points, grams: gramsText(points) });

// Gold value in taka: points x bhori rate / 960, rounded once, to the nearest paisa.
// Priced from the bhori rate itself, so 1 bhori costs exactly the rate entered.
export function goldValue(points, ratePerBhori) {
  const paisa = BigInt(points) * BigInt(Math.round(ratePerBhori * 100));
  return Number((paisa + 480n) / 960n) / 100;
}
