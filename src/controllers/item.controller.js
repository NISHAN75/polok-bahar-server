import * as service from '../services/item.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });
export const listAll = async (req, res) => res.json({ success: true, ...await service.listAllItems(req.query) });
export const list = async (req, res) => res.json({ success: true, ...await service.listItems(req.params.id, req.query) });
export const create = async (req, res) => send(res, await service.createItems(req.params.id, req.body.items, req.user._id), 201);
export const get = async (req, res) => send(res, await service.getItem(req.params.id));
export const update = async (req, res) => send(res, await service.updateItem(req.params.id, req.body, req.user._id));
export const changeStatus = async (req, res) => send(res, await service.changeStatus(req.params.id, req.body, req.user._id));
export const remove = async (req, res) => { await service.deleteItem(req.params.id, req.user._id); send(res, null); };