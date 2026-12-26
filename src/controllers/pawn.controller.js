import * as service from '../services/pawn.service.js';
import * as adjustments from '../services/pawnAdjustment.service.js';
import * as edits from '../services/pawnEdit.service.js';
import * as payments from '../services/pawnPayment.service.js';
import * as settlement from '../services/pawnSettlement.service.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });

export const list = async (req, res) => res.json({ success: true, ...await service.listPawns(res.locals.query) });
export const get = async (req, res) => send(res, await service.getPawn(req.params.id));
export const create = async (req, res) => send(res, await service.createPawn(req.body, req.user._id), 201);
export const edit = async (req, res) => send(res, await edits.editPawn(req.params.id, req.body, req.user._id));
export const cancel = async (req, res) => send(res, await edits.cancelPawn(req.params.id, req.body, req.user._id));
export const itemImage = async (req, res) => {
  const image = await service.setItemImage(req.params.id, req.params.itemId, req.file.buffer, req.user._id);
  res.json({ success: true, image });
};

export const ledger = async (req, res) => send(res, await payments.getLedger(req.params.id));
export const statements = async (req, res) => res.json({ success: true, ...await payments.listStatements(res.locals.query) });
export const getPayment = async (req, res) => send(res, await payments.getPayment(req.params.id, req.params.paymentId));
export const addPayment = async (req, res) => send(res, await payments.addPayment(req.params.id, req.body, req.user._id), 201);
export const editPayment = async (req, res) => send(res, await payments.editPayment(req.params.id, req.params.paymentId, req.body, req.user._id));

export const addAdjustment = async (req, res) => send(res, await adjustments.addAdjustment(req.params.id, req.body, req.user._id), 201);

export const settlementQuote = async (req, res) => send(res, await settlement.quoteSettlement(req.params.id, res.locals.query.date));
export const settle = async (req, res) => send(res, await settlement.settlePawn(req.params.id, req.body, req.user._id));
export const returns = async (req, res) => send(res, await settlement.listReturns(req.params.id));
export const returnGold = async (req, res) => send(res, await settlement.returnGold(req.params.id, req.body, req.user._id), 201);