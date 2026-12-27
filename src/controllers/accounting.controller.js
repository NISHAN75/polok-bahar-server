import * as service from '../services/accounting.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });

export const report = async (req, res) => send(res, await service.getReport(res.locals.query));
export const entries = async (req, res) => send(res, await service.listEntries(res.locals.query));
export const create = async (req, res) => send(res, await service.createEntry(req.body, req.user._id), 201);
export const cancel = async (req, res) => send(res, await service.cancelEntry(req.params.id, req.body.reason, req.user._id, res.locals.type));
