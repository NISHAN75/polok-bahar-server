import { permissionsFor } from '../config/permissions.js';
import * as service from '../services/employee.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });
const canManage = (req) => permissionsFor(req.user).includes('employees:manage');

export const list = async (req, res) => res.json({ success: true, ...await service.listEmployees(res.locals.query) });
export const get = async (req, res) => send(res, await service.getEmployee(req.params.id, canManage(req)));
export const create = async (req, res) => send(res, await service.createEmployee(req.body, req.user._id), 201);
export const update = async (req, res) => send(res, await service.updateEmployee(req.params.id, req.body, req.user._id));
export const status = async (req, res) => send(res, await service.setStatus(req.params.id, req.body.status, req.user._id));
export const link = async (req, res) => send(res, await service.linkUser(req.params.id, req.body.userId, req.user._id));
export const users = async (req, res) => send(res, await service.linkableUsers());
export const options = async (req, res) => send(res, await service.listOptions());
export const addOption = async (req, res) => send(res, await service.createOption(req.body), 201);
export const editOption = async (req, res) => send(res, await service.updateOption(req.params.id, req.body));
