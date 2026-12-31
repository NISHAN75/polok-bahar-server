// Silver tests. They run ONLY against TEST_MONGODB_URI (a replica set), in a new random database that is dropped at the end.
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

const TEST_URI = process.env.TEST_MONGODB_URI?.trim();
const skip = TEST_URI ? false : 'TEST_MONGODB_URI is not set: no test database to run against';
if (TEST_URI && process.env.NODE_ENV === 'production') throw new Error('Refusing to run tests with NODE_ENV=production');

const DB_NAME = `polok_bahar_test_${Date.now()}_${randomBytes(3).toString('hex')}`;
const ctx = {};
async function call(method, path, body) {
  const response = await fetch(ctx.base + path, {
    method, headers: { 'content-type': 'application/json', authorization: `Bearer ${ctx.token}` }, body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const ok = async (...args) => {
  const result = await call(...args);
  assert.ok(result.status < 300, `${args[0]} ${args[1]}: ${result.status} ${result.body.message}`);
  return result.body.data;
};
const vori = { vori: 1, ana: 0, roti: 0, point: 0 };

describe('Silver', { skip }, () => {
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
    const { createApp } = await import('../app.js');
    const { signAccess } = await import('../services/token.service.js');
    await mongoose.connection.syncIndexes();
    const sid = randomUUID();
    const user = await User.create({ name: 'owner', email: 'owner@test.local', password: 'not-used', role: 'owner', sessions: [{ sid, expiresAt: new Date(Date.now() + 3600000) }] });
    ctx.token = signAccess(user.id, sid);
    server = createApp({ nodeEnv: 'test', clientOrigins: ['http://localhost:5173'] }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    ctx.base = `http://127.0.0.1:${server.address().port}/api/v1`;
    const category = new mongoose.Types.ObjectId();
    await mongoose.connection.db.collection('categories').insertOne({ _id: category, nameBn: 'আংটি', nameEn: 'Ring', isActive: true });
    ctx.category = String(category);
  });
  after(async () => {
    server?.close();
    if (mongoose.connection.name === DB_NAME) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const product = (sku, metal, purity = '22K') => ({ nameBn: 'আংটি', nameEn: 'Ring', sku, category: ctx.category, purity, ...(metal && { metal }) });

  it('keeps gold and silver rates apart, and silver has no 24K', async () => {
    const rate = { purity: '22K', effectiveDate: '2026-01-01' };
    await ok('POST', '/gold-rates', { ...rate, ratePerBhori: 174960 });
    await ok('POST', '/gold-rates', { ...rate, metal: 'silver', ratePerBhori: 4665.6 });
    assert.equal((await ok('GET', '/gold-rates/current')).find((r) => r.purity === '22K').rate.ratePerGram, 15000);
    const silver = await ok('GET', '/gold-rates/current?metal=silver');
    assert.deepEqual(silver.map((r) => r.purity), ['22K', '21K', '18K']);
    assert.equal(silver[0].rate.ratePerGram, 400);
    assert.equal((await call('POST', '/gold-rates', { ...rate, metal: 'silver', purity: '24K', ratePerBhori: 100 })).status, 400);
    assert.equal((await call('POST', '/products', product('BAD', 'silver', '24K'))).status, 400);
  });

  it('adds silver stock and counts it separately', async () => {
    const gold = await ok('POST', '/products', product('G1'));
    const silver = await ok('POST', '/products', product('S1', 'silver'));
    // Products 2 is a separate list: each menu shows only its own products.
    await ok('POST', '/products', { ...product('B2'), book: 2 });
    const skus = async (query) => (await call('GET', `/products?${query}`)).body.data.map((p) => p.sku).sort();
    assert.deepEqual(await skus('book=1'), ['G1', 'S1']);
    assert.deepEqual(await skus('book=2'), ['B2']);
    assert.deepEqual(await skus('limit=10'), ['B2', 'G1', 'S1']);
    assert.deepEqual([gold.metal, silver.metal], ['gold', 'silver']);
    assert.equal((await call('PATCH', `/products/${silver._id}`, { metal: 'gold' })).status, 400);
    assert.equal((await call('POST', `/products/${silver._id}/items`, { items: [{ net: vori, purity: '24K' }] })).status, 400);
    [ctx.gold] = await ok('POST', `/products/${gold._id}/items`, { items: [{ net: vori }] });
    [ctx.silver] = await ok('POST', `/products/${silver._id}/items`, { items: [{ net: vori }] });
    assert.equal(ctx.silver.metal, 'silver');
    assert.equal(ctx.silver.sellingPrice, 4665.6); // 11.664 g × 400
    for (const metal of ['gold', 'silver']) {
      const summary = await ok('GET', `/inventory/summary?metal=${metal}`);
      assert.deepEqual([summary.available.pieces, summary.available.points, summary.stockIn.pieces], [1, 960, 1], metal);
    }
  });

  it('sells both on one invoice at their own rates and reports the weights apart', async () => {
    const sale = await ok('POST', '/sales', { itemIds: [ctx.gold._id, ctx.silver._id] });
    assert.deepEqual(sale.items.map((l) => [l.metal, l.rate.ratePerGram]), [['gold', 15000], ['silver', 400]]);
    const reports = await import('../services/salesReport.service.js');
    const range = { from: new Date('2000-01-01'), to: new Date('2100-01-01'), all: true };
    const overview = await reports.overview(range);
    assert.deepEqual([overview.weight.points, overview.silverWeight.points], [960, 960]);
    assert.equal((await reports.categories(range)).data.length, 2);
    assert.deepEqual((await reports.purities(range)).data.map((r) => r.metal), ['gold', 'silver']);
  });

  it('treats records saved before silver existed as gold', async () => {
    await mongoose.connection.db.collection('productitems').updateMany({ metal: 'gold' }, { $unset: { metal: '' }, $set: { status: 'in_stock' } });
    assert.equal((await ok('GET', '/inventory/summary')).available.pieces, 1);
    assert.equal((await ok('GET', '/inventory/summary?metal=silver')).available.pieces, 0);
  });
});
