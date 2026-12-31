// Sales API tests (Phase 06, Stage 2).
//
// SAFETY: these tests write and delete data. They run ONLY against the server named in TEST_MONGODB_URI, and always in a
// brand-new database with a random name (polok_bahar_test_...), which is dropped at the end. An existing database,
// including the one in .env, is never touched. If TEST_MONGODB_URI is not set, every test here is SKIPPED, not passed.
//
// Sales use MongoDB transactions, so the test server must be a replica set (a one-node replica set is enough):
//   mongod --replSet rs0 --dbpath <empty folder>        then, once:  rs.initiate()
//   TEST_MONGODB_URI="mongodb://127.0.0.1:27017/?directConnection=true" npm test
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

const TEST_URI = process.env.TEST_MONGODB_URI?.trim();
const skip = TEST_URI ? false : 'TEST_MONGODB_URI is not set: no test database to run against';
if (TEST_URI && process.env.NODE_ENV === 'production') throw new Error('Refusing to run tests with NODE_ENV=production');

const ctx = {};
const DB_NAME = `polok_bahar_test_${Date.now()}_${randomBytes(3).toString('hex')}`;
const ids = (list) => mongoose.trusted({ $in: list.map((x) => x._id ?? x) });
const oid = (value) => new mongoose.Types.ObjectId(value);
const RATE = { '24K': 11000, '22K': 10000, '21K': 9500, '18K': 8000 };
// One 22K item of 960 points (1 vori = 11.664 g) at 10,000 per gram, with 500 making and 100 other charges.
const PRICE_22K = { goldValue: 116640, makingCharge: 500, otherCharges: 100, total: 117240 };
let counter = 0;

// ---- setup -----------------------------------------------------------------------------------------------------

async function setup() {
  // The app reads its settings when it is imported, so they are set first and the app is imported afterwards.
  Object.assign(process.env, {
    NODE_ENV: 'test',
    MONGODB_URI: TEST_URI,
    CLIENT_URL: 'http://localhost:5173',
    JWT_ACCESS_SECRET: randomBytes(24).toString('hex'),
    JWT_REFRESH_SECRET: randomBytes(24).toString('hex'),
  });
  await import('../config/db.js'); // sets the same global mongoose options the real server uses (sanitizeFilter)
  await mongoose.connect(TEST_URI, { dbName: DB_NAME, serverSelectionTimeoutMS: 10000 });
  assert.equal(mongoose.connection.name, DB_NAME);

  const m = {};
  for (const name of ['Category', 'GoldRate', 'InvoiceCounter', 'Product', 'ProductItem', 'SalesInvoice', 'StockMovement', 'User', 'Purchase', 'PurchaseCounter', 'Supplier']) {
    m[name] = (await import(`../models/${name === 'PurchaseCounter' ? 'Purchase' : name}.js`))[name];
  }
  await Promise.all(Object.values(m).map((model) => model.init())); // collections and unique indexes must exist before sales
  const { createApp } = await import('../app.js');
  const { signAccess } = await import('../services/token.service.js');
  const { invoiceYear } = await import('../services/invoiceCounter.service.js');
  const { perBhori, dhakaDate } = await import('../utils/goldRate.js');
  Object.assign(ctx, { m, createApp, invoiceYear, perBhori, dhakaDate });

  ctx.users = {};
  ctx.tokens = {};
  const people = { owner: ['owner'], admin: ['admin'], manager: ['manager'], sales: ['sales'], sales2: ['sales'], accountant: ['accountant'], inventory: ['inventory'], salesExtra: ['sales', ['sales:cancel']] };
  for (const [key, [role, permissions = []]] of Object.entries(people)) {
    const sid = randomUUID();
    const user = await m.User.create({ name: `Test ${key}`, email: `${key}@test.local`, password: 'not-used', role, permissions, sessions: [{ sid, expiresAt: new Date(Date.now() + 3600000) }] });
    ctx.users[key] = user;
    ctx.tokens[key] = signAccess(user.id, sid);
  }
}

async function teardown() {
  if (mongoose.connection.name === DB_NAME) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

// Every test starts from empty stock, rates, invoices and history. The raw driver is used because the models refuse deletes.
async function reset() {
  const { m } = ctx;
  for (const name of ['Category', 'GoldRate', 'InvoiceCounter', 'Product', 'ProductItem', 'SalesInvoice', 'StockMovement', 'Purchase', 'PurchaseCounter', 'Supplier']) {
    await m[name].collection.deleteMany({});
  }
}

function useServer() {
  let server;
  before(async () => {
    server = ctx.createApp({ nodeEnv: 'test', clientOrigins: ['http://localhost:5173'] }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    ctx.base = `http://127.0.0.1:${server.address().port}/api/v1`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));
  beforeEach(reset);
}

async function call(method, path, { token, body } = {}) {
  const response = await fetch(ctx.base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const get = (path, who) => call('GET', path, { token: ctx.tokens[who] });
const post = (path, who, body) => call('POST', path, { token: ctx.tokens[who], body });
const sell = (who, itemIds, extra = {}) => post('/sales', who, { itemIds: itemIds.map(String), ...extra });
const cancel = (invoiceId, who, reason = 'Customer changed mind') => post(`/sales/${invoiceId}/cancel`, who, { reason });

// ---- data ------------------------------------------------------------------------------------------------------

async function makeRates(purities = Object.keys(RATE)) {
  for (const purity of purities) {
    await ctx.m.GoldRate.create({ purity, ratePerGram: RATE[purity], ratePerBhori: ctx.perBhori(RATE[purity]), effectiveDate: '2020-01-01', createdBy: ctx.users.owner._id });
  }
}

async function makeCategory(nameEn = 'Chain') {
  counter += 1;
  const by = ctx.users.owner._id;
  return ctx.m.Category.create({ nameBn: 'চেইন', nameEn, nameBnKey: `bn${counter}`, nameEnKey: `en${counter}`, slug: `cat-${counter}`, createdBy: by, updatedBy: by });
}

async function makeProduct({ sku = `SKU-${++counter}`, purity = '22K', category, nameEn = 'Gold Chain', nameBn = 'সোনার চেইন', makingCharge = 500, otherCharges = 100 } = {}) {
  const by = ctx.users.owner._id;
  return ctx.m.Product.create({ nameBn, nameEn, sku, category: (category ?? await makeCategory())._id, purity, makingCharge, otherCharges, createdBy: by, updatedBy: by });
}

// Items of one product. Each spec is { net (points), status, barcode, purity }.
async function makeItems(product, specs = [{}]) {
  const by = ctx.users.owner._id;
  const first = await ctx.m.ProductItem.countDocuments({ product: product._id });
  return ctx.m.ProductItem.insertMany(specs.map((spec, i) => ({
    product: product._id,
    serial: first + i + 1,
    purity: spec.purity ?? product.purity,
    grossPoints: spec.net ?? 960,
    stonePoints: 0,
    status: spec.status ?? 'in_stock',
    ...(spec.barcode && { barcode: spec.barcode }),
    createdBy: by,
    updatedBy: by,
  })));
}

// A product with n pieces in stock and rates for every purity: the usual starting point.
async function stock(n = 3, options = {}) {
  await makeRates();
  const product = await makeProduct(options);
  return { product, items: await makeItems(product, Array.from({ length: n }, () => ({}))) };
}

const statusesOf = async (items) => (await ctx.m.ProductItem.find({ _id: ids(items) }).sort({ serial: 1 }).lean()).map((item) => item.status);
const count = (name, filter = {}) => ctx.m[name].countDocuments(filter);
const mark = (items, status) => ctx.m.ProductItem.collection.updateMany({ _id: { $in: items.map((i) => i._id) } }, { $set: { status } });
const nothingChanged = async (items) => {
  assert.deepEqual(await statusesOf(items), items.map(() => 'in_stock'));
  assert.equal(await count('SalesInvoice'), 0);
  assert.equal(await count('StockMovement'), 0);
};

if (skip) it('Purchase tests', { skip }, () => {});

describe('Purchases (Phase 07)', { skip }, () => {
  before(setup);
  after(teardown);
  useServer();

  async function draft(n = 2) {
    const product = await makeProduct();
    const supplier = (await post('/suppliers', 'manager', { name: 'Karim', mobile: '01712345678', address: 'Chattogram' })).body.data;
    const line = { productId: product.id, purity: '22K', gold: { vori: 1 }, stone: { ana: 1 }, ratePerBhori: 104976, makingCharge: 100 };
    const body = { supplierId: supplier._id, date: '2026-12-20', items: Array.from({ length: n }, () => line) };
    const res = await post('/purchases', 'manager', body);
    assert.equal(res.status, 201, res.body.message);
    return { product, supplier, body, id: res.body.data._id, data: res.body.data };
  }
  const confirm = (id, who = 'manager') => post(`/purchases/${id}/confirm`, who, {});
  const stop = (id) => post(`/purchases/${id}/cancel`, 'manager', { reason: 'Wrong entry' });

  it('keeps a draft out of stock and does not subtract stone', async () => {
    const { data } = await draft(1);
    assert.equal(data.items[0].points, 960);
    assert.equal(data.grandTotal, 105076);
    assert.equal(await count('ProductItem'), 0);
    assert.equal(await count('StockMovement'), 0);
  });

  it('adds stock exactly once, even with simultaneous confirmations', async () => {
    const { id } = await draft();
    const results = await Promise.all([confirm(id), confirm(id), confirm(id, 'admin'), confirm(id, 'owner')]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
    assert.equal(await count('ProductItem', { status: 'in_stock' }), 2);
    assert.equal(await count('StockMovement', { type: 'IN', purchase: id }), 2);
    assert.match((await get(`/purchases/${id}`, 'accountant')).body.data.invoiceNo, /^PU-\d{4}-000001$/);
    assert.equal((await get('/purchases', 'manager')).body.summary.weight.points, 1920);
  });

  it('reverses stock on cancellation and keeps those items locked', async () => {
    const { id } = await draft();
    await confirm(id);
    assert.equal((await stop(id)).status, 200);
    assert.equal(await count('ProductItem', { status: 'cancelled' }), 2);
    const item = await ctx.m.ProductItem.findOne();
    assert.equal((await call('PATCH', `/items/${item.id}/status`, { token: ctx.tokens.owner, body: { status: 'in_stock', note: 'x' } })).status, 409);
    assert.equal((await stop(id)).status, 409);
    const [{ change }] = await ctx.m.StockMovement.aggregate([{ $group: { _id: null, change: { $sum: '$change' } } }]);
    assert.equal(change, 0);
  });

  it('refuses to cancel after a piece was sold, or delete a purchased item', async () => {
    await makeRates();
    const { id } = await draft();
    await confirm(id);
    const [first, second] = await ctx.m.ProductItem.find().sort({ serial: 1 });
    assert.equal((await sell('sales', [first._id])).status, 201);
    assert.equal((await stop(id)).status, 409);
    assert.equal(await count('ProductItem', { status: 'in_stock' }), 1);
    assert.equal((await call('DELETE', `/items/${second.id}`, { token: ctx.tokens.owner })).status, 409);
  });

  it('rolls back a failed confirmation', async () => {
    const { id } = await draft();
    mock.method(console, 'error', () => {});
    mock.method(ctx.m.StockMovement, 'insertMany', async () => { throw new Error('fail'); });
    try { assert.equal((await confirm(id)).status, 500); } finally { mock.restoreAll(); }
    assert.equal(await count('ProductItem'), 0);
    assert.equal(await count('PurchaseCounter'), 0);
    assert.equal((await get(`/purchases/${id}`, 'manager')).body.data.status, 'draft');
  });

  it('enforces permissions and rejects client totals or payment fields', async () => {
    const { id, body } = await draft();
    for (const who of ['sales', 'inventory', 'accountant']) assert.equal((await confirm(id, who)).status, 403);
    assert.equal((await get('/purchases', 'sales')).status, 403);
    assert.equal((await get('/suppliers', 'inventory')).status, 200);
    for (const extra of [{ grandTotal: 1 }, { paid: 1 }]) assert.equal((await post('/purchases', 'manager', { ...body, ...extra })).status, 400);
  });
});
