import * as service from '../services/purchase.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });
const id = (req) => req.params.id;
export const suppliers = async (req, res) => res.json({ success: true, ...await service.listSuppliers(res.locals.query) });
export const supplier = async (req, res) => send(res, await service.getSupplier(id(req)));
export const addSupplier = async (req, res) => send(res, await service.createSupplier(req.body, req.user._id), 201);
export const editSupplier = async (req, res) => send(res, await service.updateSupplier(id(req), req.body));
export const list = async (req, res) => res.json({ success: true, ...await service.listPurchases(res.locals.query) });
export const get = async (req, res) => send(res, await service.getPurchase(id(req)));
export const create = async (req, res) => send(res, await service.createPurchase(req.body, req.user._id), 201);
export const update = async (req, res) => send(res, await service.updatePurchase(id(req), req.body));
export const confirm = async (req, res) => send(res, await service.confirmPurchase(id(req), req.user._id));
export const cancel = async (req, res) => send(res, await service.cancelPurchase(id(req), req.body.reason, req.user._id));
