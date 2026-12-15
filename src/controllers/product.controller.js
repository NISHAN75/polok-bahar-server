import * as service from '../services/product.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });

export const list = async (req, res) => res.json({ success: true, ...await service.list(req.query) });
export const get = async (req, res) => send(res, await service.get(req.params.id));
export const create = async (req, res) => send(res, await service.create(req.body, req.user._id), 201);
export const update = async (req, res) => send(res, await service.update(req.params.id, req.body, req.user._id));
export async function remove(req, res) {
  await service.remove(req.params.id);
  res.json({ success: true });
}
export const addImage = async (req, res) => send(res, await service.addImage(req.params.id, req.file.buffer, req.user._id), 201);
export const changeImage = async (req, res) => send(res, await service.changeImage(req.params.id, req.params.imageId, req.file?.buffer, req.user._id));