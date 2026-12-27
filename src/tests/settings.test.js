// Settings tests. They run ONLY against TEST_MONGODB_URI (a replica set), in a new random database that is dropped at the end.
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

const TEST_URI = process.env.TEST_MONGODB_URI?.trim();
const skip = TEST_URI ? false : 'TEST_MONGODB_URI is not set: no test database to run against';
if (TEST_URI && process.env.NODE_ENV === 'production') throw new Error('Refusing to run tests with NODE_ENV=production');

const DB_NAME = `polok_bahar_test_${Date.now()}_${randomBytes(3).toString('hex')}`;
const ctx = { tokens: {} };
async function call(method, path, who = 'owner', body) {
  const response = await fetch(ctx.base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${ctx.tokens[who]}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const nextNumber = async () => {
  const session = await mongoose.startSession();
  let number;
  await session.withTransaction(async () => { number = (await ctx.next(session, new Date('2026-06-01'))).invoiceNo; });
  await session.endSession();
  return number;
};

describe('Settings', { skip }, () => {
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
    ({ Setting: ctx.Setting } = await import('../models/Setting.js'));
    const { InvoiceCounter } = await import('../models/InvoiceCounter.js');
    ({ nextInvoiceNumber: ctx.next } = await import('../services/invoiceCounter.service.js'));
    await Promise.all([User.init(), ctx.Setting.init(), InvoiceCounter.init()]);
    const { createApp } = await import('../app.js');
    const { signAccess } = await import('../services/token.service.js');
    for (const role of ['owner', 'admin', 'manager', 'sales']) {
      const sid = randomUUID();
      const user = await User.create({ name: role, email: `${role}@test.local`, password: 'not-used', role, sessions: [{ sid, expiresAt: new Date(Date.now() + 3600000) }] });
      ctx.tokens[role] = signAccess(user.id, sid);
    }
    server = createApp({ nodeEnv: 'test', clientOrigins: ['http://localhost:5173'] }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    ctx.base = `http://127.0.0.1:${server.address().port}/api/v1`;
  });
  after(async () => {
    server?.close();
    if (mongoose.connection.name === DB_NAME) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('returns safe defaults without writing anything', async () => {
    const { body } = await call('GET', '/settings');
    assert.equal(body.data.invoice.prefix, 'PB');
    assert.equal(await ctx.Setting.countDocuments(), 0);
    assert.doesNotMatch(JSON.stringify(body), /secret|mongodb|api_key|PublicId/i);
  });

  it('enforces permissions', async () => {
    assert.equal((await call('GET', '/settings', null)).status, 401);
    assert.equal((await call('GET', '/settings', 'sales')).status, 403);
    assert.equal((await call('GET', '/settings/app', 'sales')).body.data.history, undefined);
    for (const who of ['admin', 'manager']) assert.equal((await call('GET', '/settings', who)).status, 200);
    // Existing rule of this project: only the owner has settings:manage.
    for (const who of ['admin', 'manager', 'sales']) assert.equal((await call('PATCH', '/settings/display', who, { showGrams: false })).status, 403);
  });

  it('saves every section, changes only the sent fields and keeps one document', async () => {
    await Promise.all([
      call('PATCH', '/settings/general', 'owner', { address: 'Chattogram' }),
      call('PATCH', '/settings/regional', 'owner', { defaultLanguage: 'bn' }),
      call('PATCH', '/settings/display', 'owner', { showGrams: false }),
      call('PATCH', '/settings/inventory', 'owner', { lowStockEnabled: true, lowStockThreshold: 2 }),
    ]);
    const { data } = (await call('GET', '/settings')).body;
    assert.deepEqual([data.general.address, data.general.shopNameEn, data.regional.defaultLanguage, data.display.showGrams, data.inventory.lowStockThreshold], ['Chattogram', 'Polok Bahar Jewellers', 'bn', false, 2]);
    assert.equal(data.history.length, 4);
    assert.equal(await ctx.Setting.countDocuments(), 1);
    await assert.rejects(ctx.Setting.create({ _id: 'second' }));
  });

  it('rejects invalid and unknown fields', async () => {
    for (const [section, body] of [
      ['general', { logo: 'http://x' }], ['general', { shopNameEn: '' }], ['general', { website: 'javascript:alert(1)' }],
      ['invoice', { prefix: 'pb/1' }], ['invoice', { digits: 2 }], ['invoice', { paperSize: 'a5' }],
      ['regional', { currency: 'USD' }], ['display', { gramsPerVori: 12 }], ['inventory', { lowStockThreshold: -1 }], ['display', {}],
    ]) assert.equal((await call('PATCH', `/settings/${section}`, 'owner', body)).status, 400, JSON.stringify(body));
  });

  it('applies a new invoice style to later numbers only, without restarting the counter', async () => {
    assert.equal(await nextNumber(), 'PB-2026-000001');
    assert.equal((await call('PATCH', '/settings/invoice', 'owner', { prefix: 'PBJ', yearStyle: 'short', digits: 4 })).status, 200);
    assert.equal(await nextNumber(), 'PBJ-26-0002');
  });

  it('keeps the weight rules unchanged', async () => {
    const { POINTS, gramsText } = await import('../utils/weight.js');
    assert.deepEqual(POINTS, { vori: 960, ana: 60, roti: 10, point: 1 });
    assert.equal(gramsText(960), '11.664');
  });
});
