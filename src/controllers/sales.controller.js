import * as service from '../services/sales.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });

export const posItems = async (req, res) => res.json({ success: true, ...await service.posItems(res.locals.query) });
export const create = async (req, res) => send(res, await service.createSale(req.body, req.user._id), 201);
export const list = async (req, res) => res.json({ success: true, ...await service.listSales(res.locals.query) });
export const get = async (req, res) => send(res, await service.getSale(req.params.id));
export const cancel = async (req, res) => send(res, await service.cancelSale(req.params.id, req.body.reason, req.user._id));