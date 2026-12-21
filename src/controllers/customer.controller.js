import * as service from '../services/customer.service.js';
import { listCustomerSales } from '../services/sales.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });

export const list = async (req, res) => res.json({ success: true, ...await service.listCustomers(res.locals.query) });
export const get = async (req, res) => send(res, await service.getCustomer(req.params.id));
export const create = async (req, res) => send(res, await service.createCustomer(req.body, req.user._id), 201);
export const update = async (req, res) => send(res, await service.updateCustomer(req.params.id, req.body, req.user._id));
export const sales = async (req, res) => res.json({ success: true, ...await listCustomerSales(req.params.id, res.locals.query) });