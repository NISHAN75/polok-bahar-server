// Customer API tests (Phase 08, Step 2).
//
// SAFETY: these tests write and delete data. They run ONLY against the server named in TEST_MONGODB_URI, and always in a
// brand-new database with a random name (polok_bahar_test_...), which is dropped at the end. An existing database,
// including the one in .env, is never touched. If TEST_MONGODB_URI is not set, every test here is SKIPPED, not passed.
//
// The test server is the same as for the other suites: a replica set (a one-node replica set is enough):
//   mongod --replSet rs0 --dbpath <empty folder>        then, once:  rs.initiate()
//   TEST_MONGODB_URI="mongodb://127.0.0.1:27017/?directConnection=true" npm test
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

const TEST_URI = process.env.TEST_MONGODB_URI?.trim();
const skip = TEST_URI ? false : 'TEST_MONGODB_URI is not set: no test database to run against';
if (TEST_URI && process.env.NODE_ENV === 'production') throw new Error('Refusing to run tests with NODE_ENV=production');

const ctx = {};
const DB_NAME = `polok_bahar_test_${Date.now()}_${randomBytes(3).toString('hex')}`;
const valid = { name: 'রহিম উদ্দিন', mobile: '01712-345678', address: 'Chattogram' };

async function call(method, path, who, body) {
  const response = await fetch(ctx.base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${ctx.tokens[who]}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const add = (body = {}, who = 'sales') => call('POST', '/customers', who, { ...valid, ...body });
const search = async (text) => (await call('GET', `/customers?search=${encodeURIComponent(text)}`, 'sales')).body.data;

describe('Customers (Phase 08)', { skip }, () => {
  let server;
  before(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'test',
      MONGODB_URI: TEST_URI,
      CLIENT_URL: 'http://localhost:5173',
      JWT_ACCESS_SECRET: randomBytes(24).toString('hex'),
      JWT_REFRESH_SECRET: randomBytes(24).toString('hex'),
    });
    await import('../config/db.js');
    await mongoose.connect(TEST_URI, { dbName: DB_NAME, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, DB_NAME);
    const { User } = await import('../models/User.js');
    ({ Customer: ctx.Customer } = await import('../models/Customer.js'));
    await Promise.all([User.init(), ctx.Customer.init()]);
    const { createApp } = await import('../app.js');
    const { signAccess } = await import('../services/token.service.js');
    ctx.tokens = {};
    for (const role of ['sales', 'accountant', 'inventory']) {
      const sid = randomUUID();
      const user = await User.create({ name: role, email: `${role}@test.local`, password: 'not-used', role, sessions: [{ sid, expiresAt: new Date(Date.now() + 3600000) }] });
      ctx.tokens[role] = signAccess(user.id, sid);
    }
    server = createApp({ nodeEnv: 'test', clientOrigins: ['http://localhost:5173'] }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    ctx.base = `http://127.0.0.1:${server.address().port}/api/v1`;
  });
  beforeEach(() => ctx.Customer.deleteMany({}));
  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('creates a customer and stores a normalized mobile', async () => {
    const { status, body } = await add();
    assert.equal(status, 201);
    assert.equal(body.data.mobileKey, '01712345678');
    assert.equal(body.data.isActive, true);
  });

  it('refuses the same number written in another format', async () => {
    await add();
    for (const mobile of ['+8801712345678', '880 1712 345678', '০১৭১২৩৪৫৬৭৮']) {
      const { status, body } = await add({ name: 'Other', mobile });
      assert.equal(status, 409, mobile);
      assert.match(body.message, /রহিম/);
    }
  });

  it('saves only one of two simultaneous requests', async () => {
    const results = await Promise.all([add(), add()]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  });

  it('keeps the number unique on update and for inactive customers', async () => {
    const first = (await add()).body.data;
    const second = (await add({ mobile: '01800000000' })).body.data;
    assert.equal((await call('PATCH', `/customers/${second._id}`, 'sales', { mobile: valid.mobile })).status, 409);
    assert.equal((await call('PATCH', `/customers/${first._id}`, 'sales', { isActive: false })).status, 200);
    assert.match((await add()).body.message, /inactive/);
  });

  it('searches by name and by either mobile', async () => {
    await add({ altMobile: '01911111111' });
    for (const text of ['রহিম', '+880171234', '1911111']) assert.equal((await search(text)).length, 1, text);
    assert.equal((await search('করিম')).length, 0);
  });

  it('totals completed sales across pages, without cancelled or other customers', async () => {
    const id = (await add()).body.data._id;
    const invoices = mongoose.connection.collection('salesinvoices');
    const row = (grandTotal, status = 'completed', customer = { customerId: new mongoose.Types.ObjectId(id) }) =>
      ({ invoiceNo: randomUUID(), customer, items: [{ item: new mongoose.Types.ObjectId() }], grandTotal, status, createdAt: new Date() });
    await invoices.insertMany([
      ...Array.from({ length: 11 }, () => row(100.1)),
      row(50, 'completed', { phone: '01712-345678' }),
      row(999, 'cancelled'),
      row(777, 'completed', { customerId: new mongoose.Types.ObjectId() }),
    ]);
    const { body } = await call('GET', `/customers/${id}/sales?page=2`, 'sales');
    assert.equal(body.totalSales, 1151.1);
    await invoices.deleteMany({});
    assert.equal((await call('GET', `/customers/${id}/sales`, 'sales')).body.totalSales, 0);
  });

  it('enforces permissions and rejects unknown or invalid fields', async () => {
    assert.equal((await add({}, 'accountant')).status, 403);
    assert.equal((await call('GET', '/customers', 'accountant')).status, 200);
    assert.equal((await call('GET', '/customers', 'inventory')).status, 403);
    assert.equal((await call('GET', '/customers')).status, 401);
    for (const body of [{ mobileKey: '1' }, { balance: 5 }, { mobile: 'abc' }, { name: '' }]) {
      assert.equal((await add(body)).status, 400, JSON.stringify(body));
    }
  });
});