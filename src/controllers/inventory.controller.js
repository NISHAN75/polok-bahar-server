import * as service from '../services/inventory.service.js';

export const summary = async (req, res) => res.json({ success: true, data: await service.summary() });
export const movements = async (req, res) => res.json({ success: true, ...await service.movements(req.query) });