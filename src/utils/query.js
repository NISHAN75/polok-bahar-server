export const searchPattern = (text) => new RegExp(text.trim().slice(0, 80).normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

export const paging = (page, limit, fallback) => ({
  current: Math.min(Math.max(parseInt(page, 10) || 1, 1), 10000),
  size: Math.min(Math.max(parseInt(limit, 10) || fallback, 1), 100),
});

export const pagination = (current, size, total) => ({ page: current, limit: size, total, pages: Math.max(Math.ceil(total / size), 1) });