// Sales report tests. Same safety rule as sales.test.js: only the server in TEST_MONGODB_URI, always a new random
// database that is dropped at the end. Without TEST_MONGODB_URI the database tests are SKIPPED.
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { validateReportQuery } from '../validators/salesReport.validator.js';

const TEST_URI = process.env.TEST_MONGODB_URI?.trim();
const skip = TEST_URI ? false : 'TEST_MONGODB_URI is not set: no test database to run against';
const oid = () => new mongoose.Types.ObjectId();

describe('report query', () => {
  const run = (query) => { const res = { locals: {} }; validateReportQuery({ query }, res, () => {}); return res.locals.query; };
  it('reads Bangladesh days', () => {
    const q = run({ from: '2026-12-01', to: '2026-12-01' });
    assert.equal(q.from.toISOString(), '2026-11-30T18:00:00.000Z');
    assert.equal(q.to.toISOString(), '2026-12-01T17:59:59.999Z');
  });
  it('refuses bad input', () => {
    for (const query of [{}, { from: '2026-02-31', to: '2026-03-01' }, { from: '2026-03-02', to: '2026-03-01' }, { from: '2026-01-01', to: '2026-01-02', status: 'x' }, { from: ['2026-01-01'], to: '2026-01-02' }]) {
      assert.throws(() => run(query));
    }
  });
});

describe('sales report API', { skip }, () => {
  let server;
  let base;
  const tokens = {};
  const category = oid();
  const ring = oid();
  const chain = oid();

  const line = (product, sku, purity, points, total) => ({
    item: oid(), product, sku, purity, productName: { bn: sku, en: sku }, weight: { points }, goldValue: total - 100, total,
  });
  const invoice = (no, at, items, status = 'completed') => ({
    invoiceNo: no, createdAt: new Date(at), items, status, grandTotal: items.reduce((t, i) => t + i.total, 0),
    customer: { name: 'Test' }, ...(status === 'cancelled' && { cancelReason: 'mistake', cancelledAt: new Date(at) }),
  });
  const get = async (path, who = 'owner') => {
    const response = await fetch(`${base}/api/v1/sales/reports/${path}`, { headers: who ? { authorization: `Bearer ${tokens[who]}` } : {} });
    return { status: response.status, body: await response.json() };
  };
  const range = 'from=2026-11-01&to=2026-12-31';

  before(async () => {
    Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: TEST_URI, CLIENT_URL: 'http://localhost:5173', JWT_ACCESS_SECRET: randomBytes(24).toString('hex'), JWT_REFRESH_SECRET: randomBytes(24).toString('hex') });
    await import('../config/db.js');
    await mongoose.connect(TEST_URI, { dbName: `polok_bahar_test_${Date.now()}_${randomBytes(3).toString('hex')}` });
    const { User } = await import('../models/User.js');
    const { Product } = await import('../models/Product.js');
    const { Category } = await import('../models/Category.js');
    const { SalesInvoice } = await import('../models/SalesInvoice.js');
    const { createApp } = await import('../app.js');
    const { signAccess } = await import('../services/token.service.js');
    await SalesInvoice.init();
    for (const role of ['owner', 'manager', 'accountant', 'sales', 'pawn']) {
      const sid = randomUUID();
      const user = await User.create({ name: role, email: `${role}@test.local`, password: 'x', role, sessions: [{ sid }] });
      tokens[role] = signAccess(String(user._id), sid);
    }
    await Category.collection.insertOne({ _id: category, nameBn: 'আংটি', nameEn: 'Rings' });
    await Product.collection.insertMany([{ _id: ring, category, sku: 'R1' }, { _id: chain, category, sku: 'C1' }]);
    await SalesInvoice.collection.insertMany([
      // 00:00 on 1 December in Dhaka
      invoice('PB-2026-000001', '2026-11-30T18:00:00.000Z', [line(ring, 'R1', '22K', 960, 1000.1), line(chain, 'C1', '21K', 70, 500.2)]),
      // 23:59 on 30 November in Dhaka
      invoice('PB-2026-000002', '2026-11-30T17:59:59.999Z', [line(ring, 'R1', '22K', 5, 200)]),
      invoice('PB-2026-000003', '2026-12-05T06:00:00.000Z', [line(ring, 'R1', '22K', 100, 999)], 'cancelled'),
    ]);
    server = createApp({ nodeEnv: 'test', clientOrigins: [] }).listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.close();
    if (mongoose.connection.name?.startsWith('polok_bahar_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('totals only completed invoices', async () => {
    const { body } = await get(`overview?${range}`);
    assert.deepEqual([body.data.amount, body.data.invoices, body.data.items, body.data.weight.points, body.data.average, body.data.cancelled], [1700.3, 2, 3, 1035, 850.15, 1]);
    assert.deepEqual([body.data.weight.vori, body.data.weight.ana, body.data.weight.roti, body.data.weight.point], [1, 1, 1, 5]);
  });
  it('splits days and months at Bangladesh midnight', async () => {
    const days = (await get(`daily?${range}`)).body;
    assert.deepEqual(days.data.map((d) => [d.period, d.invoices, d.items]), [['2026-12-01', 1, 2], ['2026-11-30', 1, 1]]);
    assert.deepEqual((await get(`monthly?${range}`)).body.data.map((d) => [d.period, d.amount]), [['2026-12', 1500.3], ['2026-11', 200]]);
    assert.equal((await get('overview?from=2026-12-01&to=2026-12-01')).body.data.invoices, 1);
  });
  it('groups by product, category and purity', async () => {
    const products = (await get(`products?${range}`)).body.data;
    assert.deepEqual(products.map((p) => [p.sku, p.pieces, p.weight.points, p.amount, p.category.en]), [['R1', 2, 965, 1200.1, 'Rings'], ['C1', 1, 70, 500.2, 'Rings']]);
    assert.deepEqual((await get(`categories?${range}`)).body.data.map((c) => [c.category.en, c.pieces, c.amount]), [['Rings', 3, 1700.3]]);
    assert.deepEqual((await get(`purities?${range}`)).body.data.map((p) => [p.purity, p.pieces, p.goldValue]), [['22K', 2, 1000.1], ['21K', 1, 400.2]]);
  });
  it('lists cancelled invoices separately', async () => {
    const { data } = (await get(`cancelled?${range}`)).body;
    assert.deepEqual([data.length, data[0].invoiceNo, data[0].reason, data[0].amount, data[0].customer], [1, 'PB-2026-000003', 'mistake', 999, 'Test']);
  });
  it('paginates, exports everything and handles an empty period', async () => {
    const page = (await get(`products?${range}&limit=1&page=2`)).body;
    assert.deepEqual([page.data.length, page.data[0].sku, page.pagination.total], [1, 'C1', 2]);
    assert.equal((await get(`products?${range}&limit=1&all=1`)).body.data.length, 2);
    const empty = 'from=2020-01-01&to=2020-01-02';
    assert.equal((await get(`overview?${empty}`)).body.data.average, 0);
    assert.deepEqual((await get(`daily?${empty}`)).body.data, []);
  });
  it('allows only sales:reports', async () => {
    for (const who of ['manager', 'accountant']) assert.equal((await get(`overview?${range}`, who)).status, 200);
    for (const who of ['sales', 'pawn']) assert.equal((await get(`overview?${range}`, who)).status, 403);
    assert.equal((await get(`overview?${range}`, null)).status, 401);
    assert.equal((await get('overview?from=bad&to=2026-01-01')).status, 400);
  });
});
