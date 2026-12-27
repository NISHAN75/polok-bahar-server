import * as service from '../services/inventory.service.js';

export const summary = async (req, res) => res.json({ success: true, data: await service.summary(undefined, req.query.metal === 'silver' ? 'silver' : 'gold') });
export const movements = async (req, res) => res.json({ success: true, ...await service.movements(req.query) });