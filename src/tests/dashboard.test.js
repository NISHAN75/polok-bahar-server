// Dashboard tests. They run ONLY against TEST_MONGODB_URI (a replica set), in a new random database that is dropped at the end.
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

const TEST_URI = process.env.TEST_MONGODB_URI?.trim();
const skip = TEST_URI ? false : 'TEST_MONGODB_URI is not set: no test database to run against';
if (TEST_URI && process.env.NODE_ENV === 'production') throw new Error('Refusing to run tests with NODE_ENV=production');

const DB_NAME = `polok_bahar_test_${Date.now()}_${randomBytes(3).toString('hex')}`;
const ctx = { tokens: {} };
const id = () => new mongoose.Types.ObjectId();
async function call(path, who = 'owner') {
  const response = await fetch(`${ctx.base}/dashboard/${path}`, { headers: who ? { authorization: `Bearer ${ctx.tokens[who]}` } : {} });
  return { status: response.status, body: await response.json() };
}
const data = async (path, who) => (await call(path, who)).body.data;

describe('Dashboard', { skip }, () => {
  let server;
  before(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'test', MONGODB_URI: TEST_URI, CLIENT_URL: 'http://localhost:5173',
      JWT_ACCESS_SECRET: randomBytes(24).toString('hex'), JWT_REFRESH_SECRET: randomBytes(24).toString('hex'),
    });
    await import('../config/db.js');
    await mongoose.connect(TEST_URI, { dbName: DB_NAME, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, DB_NAME);
    const { User } = await import('../models/User.js');
    await User.init();
    const { createApp } = await import('../app.js');
    const { signAccess } = await import('../services/token.service.js');
    for (const role of ['owner', 'manager', 'accountant', 'sales', 'inventory', 'pawn']) {
      const sid = randomUUID();
      const user = await User.create({ name: role, email: `${role}@test.local`, password: 'not-used', role, sessions: [{ sid, expiresAt: new Date(Date.now() + 3600000) }] });
      ctx.tokens[role] = signAccess(user.id, sid);
    }
    server = createApp({ nodeEnv: 'test', clientOrigins: ['http://localhost:5173'] }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    ctx.base = `http://127.0.0.1:${server.address().port}/api/v1`;
    ctx.service = await import('../services/dashboard.service.js');
  });
  after(async () => {
    server?.close();
    if (mongoose.connection.name === DB_NAME) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('handles an empty database', async () => {
    const o = await data('overview');
    assert.deepEqual([o.sales.today, o.inventory.available.pieces, o.activeProducts, o.activeEmployees], [{ amount: 0, invoices: 0 }, 0, 0, 0]);
    assert.equal((await data('sales-trend?range=12m')).length, 12);
    assert.deepEqual(await data('category-sales'), []);
    assert.deepEqual(await data('recent-activities'), []);
    assert.equal((await data('inventory-summary')).purities.length, 4);
  });

  it('uses Bangladesh day, month and year boundaries', () => {
    const iso = (period) => Object.values(ctx.service.periodRange(period, '2026-01-01')).map((d) => d.toISOString());
    assert.deepEqual(iso('today'), ['2025-12-31T18:00:00.000Z', '2026-01-01T17:59:59.999Z']);
    assert.deepEqual(iso('lastMonth'), ['2025-11-30T18:00:00.000Z', '2025-12-31T17:59:59.999Z']);
    assert.equal(iso('year')[0], '2025-12-31T18:00:00.000Z');
  });

  it('counts completed invoices only, by the Bangladesh day, with categories', async () => {
    const db = mongoose.connection.db;
    const category = id();
    const product = id();
    ctx.product = product;
    await db.collection('categories').insertOne({ _id: category, nameBn: 'আংটি', nameEn: 'Ring' });
    await db.collection('products').insertOne({ _id: product, category, isActive: true, nameEn: 'Ring', nameBn: 'আংটি' });
    const { dhakaDate } = await import('../utils/goldRate.js');
    const start = new Date(`${dhakaDate()}T00:00:00+06:00`).getTime();
    const invoice = (n, at, amount, status = 'completed') => ({
      invoiceNo: `PB-2026-00000${n}`, status, createdAt: new Date(at), grandTotal: amount, ...(status === 'cancelled' && { cancelledAt: new Date(at) }),
      items: [{ item: id(), product, weight: { points: 960 }, total: amount, goldValue: amount }],
    });
    // Just after and just before Dhaka midnight, and a cancelled one.
    await db.collection('salesinvoices').insertMany([invoice(1, start + 1, 100.1), invoice(2, start - 1, 50), invoice(3, start + 2, 999, 'cancelled')]);
    const { sales } = await data('overview?period=week');
    assert.deepEqual(sales.today, { amount: 100.1, invoices: 1 });
    assert.deepEqual(sales.selected, { amount: 150.1, invoices: 2 });
    const trend = await data('sales-trend?range=7d');
    assert.deepEqual(trend.slice(-2).map((t) => [t.amount, t.invoices]), [[50, 1], [100.1, 1]]);
    const [ring] = await data('category-sales?period=week');
    assert.deepEqual([ring.category.en, ring.pieces, ring.amount], ['Ring', 2, 150.1]);
    assert.deepEqual((await data('recent-activities')).map((a) => a.type).sort(), ['cancel', 'sale', 'sale']);
  });

  it('totals stock from ProductItem records and lists damaged, lost and reserved pieces', async () => {
    const item = (serial, status, netPoints) => ({ product: ctx.product, serial, purity: '22K', status, netPoints, createdAt: new Date(), updatedAt: new Date() });
    await mongoose.connection.db.collection('productitems').insertMany([item(1, 'in_stock', 960), item(2, 'in_stock', 480), item(3, 'damaged', 100), item(4, 'lost', 100), item(5, 'sold', 100)]);
    const { inventory } = await data('overview');
    assert.deepEqual([inventory.available.pieces, inventory.available.points], [2, 1440]);
    const s = await data('inventory-summary');
    assert.deepEqual(s.counts, { damaged: 1, lost: 1, reserved: 0 });
    assert.equal(s.flagged.length, 2);
  });

  it('sends each role only what it may see', async () => {
    const keys = async (who) => Object.keys(await data('overview', who)).sort().join();
    assert.equal(await keys('owner'), 'activeEmployees,activeProducts,categories,inventory,sales');
    assert.equal(await keys('accountant'), 'sales');
    assert.equal(await keys('pawn'), '');
    assert.doesNotMatch(await keys('sales'), /activeEmployees/);
    assert.doesNotMatch(await keys('inventory'), /sales/);
    assert.equal((await call('sales-trend', 'sales')).status, 403);
    assert.equal((await call('category-sales', 'inventory')).status, 403);
    assert.equal((await call('inventory-summary', 'accountant')).status, 403);
    assert.equal((await data('recent-activities', 'inventory')).filter((a) => a.type === 'sale').length, 0);
    assert.equal((await call('overview', null)).status, 401);
  });

  it('rejects invalid ranges', async () => {
    for (const path of ['overview?period=all', 'sales-trend?range=1y', 'category-sales?from=2026-01-01', 'recent-activities?limit=999']) {
      assert.equal((await call(path)).status, 400, path);
    }
  });
});
