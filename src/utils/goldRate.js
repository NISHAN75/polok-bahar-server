export const PURITIES = ['24K', '22K', '21K', '18K'];
export const GRAMS_PER_BHORI = 11.664;

export const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
// Whole paisa and whole milligrams, so floating point cannot shift the result.
// The rate is entered per bhori. The gram rate is only for reference; no price is calculated from it.
export const perGram = (ratePerBhori) => round2(ratePerBhori / GRAMS_PER_BHORI);
export const perBhori = (ratePerGram) => Math.round((Math.round(ratePerGram * 100) * 11664) / 1000) / 100;
// Business date in Bangladesh, as YYYY-MM-DD.
export const dhakaDate = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });