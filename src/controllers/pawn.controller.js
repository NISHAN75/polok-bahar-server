import * as service from '../services/pawn.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });

export const list = async (req, res) => res.json({ success: true, ...await service.listPawns(res.locals.query) });
export const get = async (req, res) => send(res, await service.getPawn(req.params.id));
export const create = async (req, res) => send(res, await service.createPawn(req.body, req.user._id), 201);
export const itemImage = async (req, res) => {
  const image = await service.setItemImage(req.params.id, req.params.itemId, req.file.buffer, req.user._id);
  res.json({ success: true, image });
};