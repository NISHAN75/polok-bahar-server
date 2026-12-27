import * as service from '../services/settings.service.js';

const send = (res, data) => res.json({ success: true, data });
export const app = async (req, res) => send(res, await service.appSettings());
export const get = async (req, res) => send(res, await service.getSettings());
export const update = (section) => async (req, res) => send(res, await service.updateSection(section, req.body, req.user._id));
export const prepare = async (req, res, next) => { await service.ensureSettings(); req.params.id = 'main'; next(); };
