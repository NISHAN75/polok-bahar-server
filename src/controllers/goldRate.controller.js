import * as service from '../services/goldRate.service.js';

export const list = async (req, res) => res.json({ success: true, ...await service.history(req.query) });
export const current = async (req, res) => res.json({ success: true, data: await service.getCurrentRates(undefined, req.query.metal) });
export const create = async (req, res) => res.status(201).json({ success: true, data: await service.create(req.body, req.user._id) });