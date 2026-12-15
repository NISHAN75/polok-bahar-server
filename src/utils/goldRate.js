export const PURITIES = ['24K', '22K', '21K', '18K'];
export const GRAMS_PER_BHORI = 11.664;

export const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
// Whole paisa and whole milligrams, so floating point cannot shift the result.
export const perBhori = (ratePerGram) => Math.round((Math.round(ratePerGram * 100) * 11664) / 1000) / 100;
// For Product and Inventory: value of the net gold weight at a given rate.
export const goldValue = (netGrams, ratePerGram) => round2(netGrams * ratePerGram);
// Business date in Bangladesh, as YYYY-MM-DD.
export const dhakaDate = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });