const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';

// One stored form per number: "+880 1712-345678", "8801712345678" and "০১৭১২৩৪৫৬৭৮" all become "01712345678".
export function normalizeMobile(value) {
  return value
    .replace(/[০-৯]/g, (digit) => BANGLA_DIGITS.indexOf(digit))
    .replace(/[\s()-]/g, '')
    .replace(/^(\+|00)?880(?=1)/, '0');
}

export const isMobile = (value) => /^\+?\d{6,15}$/.test(normalizeMobile(value));