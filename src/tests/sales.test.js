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
  for (const name of ['Category', 'GoldRate', 'InvoiceCounter', 'Product', 'ProductItem', 'SalesInvoice', 'StockMovement', 'User']) {
    m[name] = (await import(`../models/${name}.js`))[name];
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
  for (const name of ['Category', 'GoldRate', 'InvoiceCounter', 'Product', 'ProductItem', 'SalesInvoice', 'StockMovement']) {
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

// ---- tests -----------------------------------------------------------------------------------------------------

// Without a test database nothing can run. Say so as a visible skipped test, so an empty run is never mistaken for a pass.
if (skip) it('Sales API tests', { skip }, () => {});

describe('Sales API (Phase 06, Stage 2)', { skip }, () => {
  before(setup);
  after(teardown);

  describe('POS items: GET /sales/pos/items', () => {
    useServer();

    async function seedPos() {
      await makeRates();
      const chains = await makeCategory('Chain');
      const rings = await makeCategory('Ring');
      const chain = await makeProduct({ sku: 'CH-001', category: chains, nameEn: 'Gold Chain', nameBn: 'সোনার চেইন', purity: '22K' });
      const ring = await makeProduct({ sku: 'RN-001', category: rings, nameEn: 'Gold Ring', nameBn: 'সোনার আংটি', purity: '18K' });
      const chainItems = await makeItems(chain, [{}, { barcode: 'BC-AAA-0001' }, {}, { status: 'sold' }, { status: 'damaged' }]);
      const ringItems = await makeItems(ring, [{}, {}]);
      return { chains, rings, chain, ring, chainItems, ringItems };
    }

    it('lists only in_stock items, with the current rate and a server-calculated price', async () => {
      await seedPos();
      const { status, body } = await get('/sales/pos/items', 'sales');
      assert.equal(status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.length, 5);
      assert.ok(body.data.every((row) => row.status === 'in_stock'));
      const chain = body.data.find((row) => row.sku === 'CH-001');
      assert.equal(chain.sellingPrice, PRICE_22K.total);
      assert.equal(chain.goldValue, PRICE_22K.goldValue);
      assert.equal(chain.rate.ratePerGram, RATE['22K']);
      assert.equal(chain.net.points, 960);
      const ring = body.data.find((row) => row.sku === 'RN-001');
      assert.equal(ring.rate.ratePerGram, RATE['18K']);
      assert.equal(ring.sellingPrice, 93912); // 11.664 g x 8000 = 93,312 gold, plus 500 making and 100 other charges
    });

    it('searches by product name, SKU, serial number and barcode', async () => {
      await seedPos();
      const names = async (query) => (await get(`/sales/pos/items?${query}`, 'sales')).body.data;
      assert.equal((await names('search=ch-001')).length, 3);
      assert.equal((await names('search=Ring')).length, 2);
      assert.equal((await names(`search=${encodeURIComponent('চেইন')}`)).length, 3);
      assert.equal((await names('search=2')).length, 2); // serial 2 of the chain and of the ring; sold/damaged pieces never show
      const byBarcode = await names('search=BC-AAA-0001');
      assert.equal(byBarcode.length, 1);
      assert.equal(byBarcode[0].barcode, 'BC-AAA-0001');
      assert.equal((await names('search=nothing-like-this')).length, 0);
    });

    it('filters by category and purity, and paginates', async () => {
      const { rings } = await seedPos();
      const rows = async (query) => (await get(`/sales/pos/items?${query}`, 'sales')).body;
      assert.equal((await rows(`category=${rings._id}`)).data.length, 2);
      assert.equal((await rows('purity=22K')).data.length, 3);
      assert.equal((await rows('purity=18K')).data.length, 2);
      const page = await rows('limit=2&page=2');
      assert.equal(page.data.length, 2);
      assert.deepEqual(page.pagination, { page: 2, limit: 2, total: 5, pages: 3 });
      assert.equal((await get('/sales/pos/items?purity=99K', 'sales')).status, 400);
      assert.equal((await get('/sales/pos/items?category=abc', 'sales')).status, 400);
      assert.equal((await get('/sales/pos/items?search=a&search=b', 'sales')).status, 400);
    });

    it('shows no price when the rate is missing, instead of guessing one', async () => {
      await seedPos();
      await ctx.m.GoldRate.collection.deleteMany({ purity: '18K' });
      const rows = (await get('/sales/pos/items?purity=18K', 'sales')).body.data;
      assert.equal(rows.length, 2);
      assert.ok(rows.every((row) => row.sellingPrice === null && row.rate === null));
    });

    it('needs the sales:create permission', async () => {
      await seedPos();
      assert.equal((await call('GET', '/sales/pos/items')).status, 401);
      assert.equal((await get('/sales/pos/items', 'accountant')).status, 403);
      assert.equal((await get('/sales/pos/items', 'inventory')).status, 403);
      assert.equal((await get('/sales/pos/items', 'manager')).status, 200);
      assert.equal((await get('/sales/pos/items', 'sales')).status, 200);
    });
  });

  describe('Create sale: POST /sales', () => {
    useServer();

    it('creates an invoice with server-side prices, an immutable snapshot, sold items and an invoice number', async () => {
      const { items } = await stock(3);
      const { status, body } = await sell('sales', [items[0]._id, items[1]._id], { customer: { name: 'Rahim Uddin', phone: '01712345678', address: 'Chattogram' } });
      assert.equal(status, 201);
      const invoice = body.data;
      assert.match(invoice.invoiceNo, new RegExp(`^PB-${ctx.invoiceYear()}-000001$`));
      assert.equal(invoice.status, 'completed');
      assert.equal(invoice.isWalkIn, false);
      assert.equal(invoice.customer.name, 'Rahim Uddin');
      assert.equal(invoice.items.length, 2);
      for (const line of invoice.items) {
        assert.deepEqual({ goldValue: line.goldValue, makingCharge: line.makingCharge, otherCharges: line.otherCharges, total: line.total }, PRICE_22K);
        assert.deepEqual({ vori: line.weight.vori, ana: line.weight.ana, roti: line.weight.roti, point: line.weight.point, points: line.weight.points, grams: line.weight.grams }, { vori: 1, ana: 0, roti: 0, point: 0, points: 960, grams: '11.664' });
        assert.equal(line.rate.ratePerGram, RATE['22K']);
        assert.equal(line.purity, '22K');
        assert.equal(line.productName.en, 'Gold Chain');
      }
      assert.equal(invoice.subtotal, 2 * PRICE_22K.total);
      assert.equal(invoice.grandTotal, 2 * PRICE_22K.total);
      assert.equal(invoice.createdBy.name, 'Test sales');
      assert.deepEqual(await statusesOf(items), ['sold', 'sold', 'in_stock']);
      assert.equal(await count('SalesInvoice'), 1);
      // No payment system: nothing about payment, paid, due or refund is stored or returned.
      assert.doesNotMatch(JSON.stringify(invoice), /payment|paid|\bdue\b|refund|cash|bkash|nagad/i);
    });

    it('records a walk-in sale without customer details', async () => {
      const { items } = await stock(2);
      const plain = await sell('sales', [items[0]._id]);
      assert.equal(plain.status, 201);
      assert.equal(plain.body.data.isWalkIn, true);
      const flagged = await sell('sales', [items[1]._id], { isWalkIn: true });
      assert.equal(flagged.status, 201);
      assert.equal(flagged.body.data.isWalkIn, true);
      assert.deepEqual(flagged.body.data.customer, { name: '', phone: '', address: '' });
    });

    it('rejects an inconsistent walk-in flag and bad customer details', async () => {
      const { items } = await stock(1);
      const id = String(items[0]._id);
      const bad = async (body) => (await post('/sales', 'sales', { itemIds: [id], ...body })).status;
      assert.equal(await bad({ isWalkIn: true, customer: { name: 'Rahim' } }), 400);
      assert.equal(await bad({ isWalkIn: false }), 400);
      assert.equal(await bad({ isWalkIn: 'yes' }), 400);
      assert.equal(await bad({ customer: { address: 'Only an address' } }), 400);
      assert.equal(await bad({ customer: { phone: 'call me maybe' } }), 400);
      assert.equal(await bad({ customer: { name: 'x'.repeat(121) } }), 400);
      assert.equal(await bad({ customer: { name: { $gt: '' } } }), 400);
      assert.equal(await bad({ customer: 'Rahim' }), 400);
      await nothingChanged(items);
    });

    it('refuses any price, total or payment sent by the client', async () => {
      const { items } = await stock(1);
      const id = String(items[0]._id);
      const attempts = [
        { price: 1 }, { total: 1 }, { grandTotal: 1 }, { discount: 100 }, { payment: { method: 'cash', amount: 1 } }, { status: 'completed' },
        { items: [{ item: id, total: 1 }] }, { customer: { name: 'A', discount: 5 } }, { createdBy: String(ctx.users.owner._id) },
      ];
      for (const extra of attempts) {
        const { status, body } = await post('/sales', 'sales', { itemIds: [id], ...extra });
        assert.equal(status, 400, JSON.stringify(extra));
        assert.match(body.message, /Unexpected field/);
      }
      await nothingChanged(items);
    });

    it('validates the item ids', async () => {
      const { items } = await stock(1);
      const bad = async (itemIds) => (await post('/sales', 'sales', { itemIds })).status;
      assert.equal(await bad([]), 400);
      assert.equal(await bad('abc'), 400);
      assert.equal(await bad(undefined), 400);
      assert.equal(await bad(['not-an-id']), 400);
      assert.equal(await bad([{ $ne: null }]), 400);
      assert.equal(await bad(Array.from({ length: 51 }, () => String(new mongoose.Types.ObjectId()))), 400);
      assert.equal(await bad([String(new mongoose.Types.ObjectId())]), 404);
      assert.equal((await post('/sales', 'sales', 'just text')).status, 400);
      assert.equal((await post('/sales', 'sales', [String(items[0]._id)])).status, 400);
      await nothingChanged(items);
    });

    it('needs the sales:create permission and a login', async () => {
      const { items } = await stock(1);
      const body = { itemIds: [String(items[0]._id)] };
      assert.equal((await call('POST', '/sales', { body })).status, 401);
      assert.equal((await post('/sales', 'accountant', body)).status, 403);
      assert.equal((await post('/sales', 'inventory', body)).status, 403);
      await nothingChanged(items);
      assert.equal((await post('/sales', 'sales', body)).status, 201);
    });

    it('rejects an unavailable item and changes nothing, even for the available ones in the same request', async () => {
      const { product, items } = await stock(2);
      const [sold, damaged] = await makeItems(product, [{ status: 'sold' }, { status: 'damaged' }]);
      for (const bad of [sold, damaged]) {
        const { status, body } = await sell('sales', [items[0]._id, bad._id]);
        assert.equal(status, 409);
        assert.match(body.message, /not available/);
      }
      assert.deepEqual(await statusesOf(items), ['in_stock', 'in_stock']);
      assert.equal(await count('SalesInvoice'), 0);
      assert.equal(await count('StockMovement'), 0);
    });

    it('rejects the same item submitted twice', async () => {
      const { items } = await stock(2);
      const { status, body } = await sell('sales', [items[0]._id, items[1]._id, items[0]._id]);
      assert.equal(status, 400);
      assert.match(body.message, /twice/);
      await nothingChanged(items);
    });

    it('rejects the sale when a required gold rate is missing, and uses no invoice number', async () => {
      await makeRates(['22K']); // no 18K rate
      const chain = await makeProduct({ purity: '22K' });
      const ring = await makeProduct({ purity: '18K', nameEn: 'Gold Ring' });
      const [a] = await makeItems(chain);
      const [b] = await makeItems(ring);
      const { status, body } = await sell('sales', [a._id, b._id]);
      assert.equal(status, 409);
      assert.match(body.message, /No gold rate is set for 18K/);
      await nothingChanged([a, b]);
      assert.equal(await count('InvoiceCounter'), 0);
      // Once the rate exists, the next invoice is number 1: the failed attempt left no gap.
      await makeRates(['18K']);
      const retry = await sell('sales', [a._id, b._id]);
      assert.equal(retry.status, 201);
      assert.match(retry.body.data.invoiceNo, /-000001$/);
    });
  });

  describe('Concurrency and invoice numbers', () => {
    useServer();

    it('lets only one of many simultaneous sales of the same item succeed', async () => {
      const { items } = await stock(1);
      const who = ['sales', 'sales2', 'manager', 'admin'];
      const results = await Promise.all(Array.from({ length: 8 }, (_, i) => sell(who[i % who.length], [items[0]._id])));
      const statuses = results.map((r) => r.status).sort();
      assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409, 409, 409]);
      assert.equal(await count('SalesInvoice'), 1);
      assert.equal(await count('StockMovement'), 1);
      assert.deepEqual(await statusesOf(items), ['sold']);
      assert.equal((await ctx.m.InvoiceCounter.findOne().lean()).seq, 1);
    });

    it('never half-sells when two sales overlap on one item', async () => {
      const { items } = await stock(3);
      const [x, y, z] = items;
      const results = await Promise.all([sell('sales', [x._id, y._id]), sell('sales2', [y._id, z._id])]);
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
      assert.equal(await count('SalesInvoice'), 1);
      assert.equal(await count('StockMovement'), 2);
      const statuses = await statusesOf(items);
      assert.equal(statuses.filter((s) => s === 'sold').length, 2);
      assert.equal(statuses[1], 'sold'); // the shared item is sold exactly once
    });

    it('gives every simultaneous sale a unique invoice number, with no gaps', async () => {
      const { product } = await stock(0);
      const items = await makeItems(product, Array.from({ length: 10 }, () => ({})));
      const who = ['sales', 'sales2', 'manager'];
      const results = await Promise.all(items.map((item, i) => sell(who[i % who.length], [item._id])));
      assert.ok(results.every((r) => r.status === 201), JSON.stringify(results.map((r) => r.status)));
      const numbers = results.map((r) => r.body.data.invoiceNo).sort();
      assert.equal(new Set(numbers).size, 10);
      const year = ctx.invoiceYear();
      assert.deepEqual(numbers, Array.from({ length: 10 }, (_, i) => `PB-${year}-${String(i + 1).padStart(6, '0')}`));
      assert.equal((await ctx.m.InvoiceCounter.findOne().lean()).seq, 10);
    });

    it('is protected by unique indexes in the database itself', async () => {
      const { items } = await stock(2);
      const first = (await sell('sales', [items[0]._id])).body.data;
      const stored = await ctx.m.SalesInvoice.collection.findOne({ _id: oid(first._id) });
      // The same invoice number twice.
      await assert.rejects(ctx.m.SalesInvoice.collection.insertOne({ ...stored, _id: new mongoose.Types.ObjectId(), items: [{ ...stored.items[0], _id: new mongoose.Types.ObjectId(), item: items[1]._id }] }), { code: 11000 });
      // The same piece on a second completed invoice.
      await assert.rejects(ctx.m.SalesInvoice.collection.insertOne({ ...stored, _id: new mongoose.Types.ObjectId(), invoiceNo: `PB-${ctx.invoiceYear()}-999999` }), { code: 11000 });
    });
  });

  describe('Stock movements and rollback', () => {
    useServer();

    it('creates one OUT movement per item, linked to the invoice, and keeps Inventory working', async () => {
      const { items } = await stock(3);
      const invoice = (await sell('sales', [items[0]._id, items[2]._id])).body.data;
      const moves = await ctx.m.StockMovement.find({ invoice: invoice._id }).sort({ serial: 1 }).lean();
      assert.equal(moves.length, 2);
      for (const move of moves) {
        assert.equal(move.type, 'OUT');
        assert.equal(move.fromStatus, 'in_stock');
        assert.equal(move.toStatus, 'sold');
        assert.equal(move.points, 960);
        assert.equal(move.change, -960);
        assert.equal(String(move.performedBy), String(ctx.users.sales._id));
        assert.equal(move.note, `Sold - ${invoice.invoiceNo}`);
      }
      assert.deepEqual(moves.map((m) => String(m.item)), [String(items[0]._id), String(items[2]._id)]);
      // The existing Inventory module reads the same movements.
      const history = await get('/inventory/movements?type=OUT', 'owner');
      assert.equal(history.status, 200);
      assert.equal(history.body.pagination.total, 2);
      const summary = await get('/inventory/summary', 'owner');
      assert.equal(summary.status, 200);
      assert.equal(summary.body.data.available.points, 960);
    });

    for (const [label, target, name] of [['saving the stock movements', 'StockMovement', 'insertMany'], ['saving the invoice', 'SalesInvoice', 'create']]) {
      it(`rolls everything back if ${label} fails`, async () => {
        const { items } = await stock(2);
        mock.method(console, 'error', () => {});
        mock.method(ctx.m[target], name, async () => { throw new Error('secret disk failure details'); });
        let result;
        try {
          result = await sell('sales', [items[0]._id, items[1]._id]);
        } finally {
          mock.restoreAll();
        }
        assert.equal(result.status, 500);
        assert.equal(result.body.message, 'Something went wrong'); // no internal details
        assert.doesNotMatch(JSON.stringify(result.body), /secret|disk|stack/i);
        await nothingChanged(items);
        assert.equal(await count('InvoiceCounter'), 0); // the invoice number was rolled back too
        // The system is healthy afterwards: the same items can be sold, as invoice number 1.
        const retry = await sell('sales', [items[0]._id, items[1]._id]);
        assert.equal(retry.status, 201);
        assert.match(retry.body.data.invoiceNo, /-000001$/);
      });
    }

    it('rolls a cancellation back if saving its movements fails', async () => {
      const { items } = await stock(2);
      const invoice = (await sell('sales', [items[0]._id, items[1]._id])).body.data;
      mock.method(console, 'error', () => {});
      mock.method(ctx.m.StockMovement, 'insertMany', async () => { throw new Error('secret disk failure details'); });
      let result;
      try {
        result = await cancel(invoice._id, 'manager');
      } finally {
        mock.restoreAll();
      }
      assert.equal(result.status, 500);
      assert.equal(result.body.message, 'Something went wrong');
      assert.deepEqual(await statusesOf(items), ['sold', 'sold']);
      const stored = await ctx.m.SalesInvoice.findById(invoice._id).lean();
      assert.equal(stored.status, 'completed');
      assert.equal(stored.cancelReason, undefined);
      assert.equal(await count('StockMovement', { type: 'IN' }), 0);
    });
  });

  describe('History and details: GET /sales, GET /sales/:id', () => {
    useServer();

    async function seedHistory() {
      const { items } = await stock(4);
      const a = (await sell('sales', [items[0]._id], { customer: { name: 'Rahim Uddin', phone: '01711111111' } })).body.data;
      const b = (await sell('sales', [items[1]._id, items[2]._id], { customer: { name: 'Karim Hossain', phone: '01822222222' } })).body.data;
      const c = (await sell('manager', [items[3]._id])).body.data; // walk-in
      // Spread the invoices over three days, so the date filter can be checked (Dhaka is UTC+6).
      const setDate = (invoice, iso) => ctx.m.SalesInvoice.collection.updateOne({ _id: oid(invoice._id) }, { $set: { createdAt: new Date(iso) } });
      await setDate(a, '2026-01-10T05:00:00Z'); // 10 Jan, 11:00 in Dhaka
      await setDate(b, '2026-01-10T18:30:00Z'); // 11 Jan, 00:30 in Dhaka
      await setDate(c, '2026-01-15T05:00:00Z');
      return { items, a, b, c };
    }
    const list = async (query = '', who = 'sales') => (await get(`/sales${query}`, who)).body;

    it('lists invoices, newest first, with pagination', async () => {
      const { a, b, c } = await seedHistory();
      const all = await get('/sales', 'sales');
      assert.equal(all.status, 200);
      assert.deepEqual(all.body.data.map((row) => row.invoiceNo), [c.invoiceNo, b.invoiceNo, a.invoiceNo]);
      assert.equal(all.body.data[1].itemCount, 2);
      assert.equal(all.body.data[1].grandTotal, 2 * PRICE_22K.total);
      assert.equal(all.body.data[2].items, undefined); // the list is a summary, not the full snapshot
      const page = await list('?limit=2&page=2');
      assert.equal(page.data.length, 1);
      assert.deepEqual(page.pagination, { page: 2, limit: 2, total: 3, pages: 2 });
    });

    it('searches by invoice number, customer name and phone', async () => {
      const { a, b } = await seedHistory();
      assert.deepEqual((await list(`?search=${a.invoiceNo}`)).data.map((r) => r.invoiceNo), [a.invoiceNo]);
      assert.deepEqual((await list('?search=000002')).data.map((r) => r.invoiceNo), [b.invoiceNo]);
      assert.deepEqual((await list('?search=karim')).data.map((r) => r.invoiceNo), [b.invoiceNo]);
      assert.deepEqual((await list('?search=01711111')).data.map((r) => r.invoiceNo), [a.invoiceNo]);
      assert.equal((await list('?search=.*')).data.length, 0); // a regex is taken as plain text
      assert.equal((await list('?search=zzz')).data.length, 0);
    });

    it('filters by date range using the Dhaka calendar day', async () => {
      const { a, b, c } = await seedHistory();
      const numbers = async (query) => (await list(query)).data.map((r) => r.invoiceNo).sort();
      assert.deepEqual(await numbers('?from=2026-01-10&to=2026-01-10'), [a.invoiceNo]);
      assert.deepEqual(await numbers('?from=2026-01-11&to=2026-01-11'), [b.invoiceNo]);
      assert.deepEqual(await numbers('?from=2026-01-11'), [b.invoiceNo, c.invoiceNo].sort());
      assert.deepEqual(await numbers('?to=2026-01-10'), [a.invoiceNo]);
      assert.equal((await get('/sales?from=2026-02-31', 'sales')).status, 400);
      assert.equal((await get('/sales?from=10-01-2026', 'sales')).status, 400);
      assert.equal((await get('/sales?from=2026-01-12&to=2026-01-10', 'sales')).status, 400);
    });

    it('filters by status and sorts', async () => {
      const { a, b } = await seedHistory();
      assert.equal((await cancel(a._id, 'manager')).status, 200);
      assert.deepEqual((await list('?status=cancelled')).data.map((r) => r.invoiceNo), [a.invoiceNo]);
      assert.equal((await list('?status=completed')).data.length, 2);
      assert.equal((await list('?status=all')).data.length, 3);
      const cheapFirst = (await list('?sort=grandTotal&order=asc&status=completed')).data;
      assert.deepEqual(cheapFirst.map((r) => r.grandTotal), [PRICE_22K.total, 2 * PRICE_22K.total]);
      assert.equal((await list('?sort=invoiceNo&order=asc')).data[0].invoiceNo, a.invoiceNo);
      assert.equal((await list(`?sort=grandTotal&order=desc&status=completed`)).data[0].invoiceNo, b.invoiceNo);
      assert.equal((await get('/sales?status=paid', 'sales')).status, 400);
      assert.equal((await get('/sales?sort=password', 'sales')).status, 400);
      assert.equal((await get('/sales?order=sideways', 'sales')).status, 400);
    });

    it('returns the full invoice snapshot, which never changes when products or gold rates change', async () => {
      const { product, items } = await stock(2);
      const sale = (await sell('sales', [items[0]._id], { customer: { name: 'Rahim', phone: '01711111111' } })).body.data;
      const before = (await get(`/sales/${sale._id}`, 'accountant')).body.data;
      assert.deepEqual(before, sale);
      assert.equal(before.items[0].total, PRICE_22K.total);

      // Prices, names and rates change after the sale.
      await ctx.m.GoldRate.create({ purity: '22K', ratePerGram: 99999, ratePerBhori: ctx.perBhori(99999), effectiveDate: ctx.dhakaDate(), createdBy: ctx.users.owner._id });
      await ctx.m.Product.updateOne({ _id: product._id }, { $set: { makingCharge: 9999, otherCharges: 8888, nameEn: 'Renamed', sku: 'CHANGED-1' } });
      const afterChange = (await get(`/sales/${sale._id}`, 'owner')).body.data;
      assert.deepEqual(afterChange, before);
      // The stock list follows the new rate, the invoice does not.
      const pos = (await get('/sales/pos/items', 'sales')).body.data[0];
      assert.notEqual(pos.sellingPrice, PRICE_22K.total);
    });

    it('returns 404 for an unknown invoice and 400 for a bad id', async () => {
      await stock(1);
      assert.equal((await get(`/sales/${new mongoose.Types.ObjectId()}`, 'sales')).status, 404);
      assert.equal((await get('/sales/not-an-id', 'sales')).status, 400);
      assert.equal((await get('/sales/%7B%22%24ne%22%3Anull%7D', 'sales')).status, 400);
    });

    it('needs the sales:view permission and a login', async () => {
      const { a } = await seedHistory();
      assert.equal((await call('GET', '/sales')).status, 401);
      assert.equal((await call('GET', `/sales/${a._id}`)).status, 401);
      assert.equal((await get('/sales', 'inventory')).status, 403);
      assert.equal((await get(`/sales/${a._id}`, 'inventory')).status, 403);
      assert.equal((await get('/sales', 'accountant')).status, 200);
    });
  });

  describe('Cancel sale: POST /sales/:id/cancel', () => {
    useServer();

    async function sold(count_ = 2) {
      const { items } = await stock(count_ + 1);
      const sale = items.slice(0, count_);
      const invoice = (await sell('sales', sale.map((i) => i._id), { customer: { name: 'Rahim' } })).body.data;
      return { items, sale, invoice };
    }

    it('cancels a completed invoice: items back in stock, IN movements, invoice kept with cancellation details', async () => {
      const { sale, invoice } = await sold(2);
      const { status, body } = await cancel(invoice._id, 'manager', 'Wrong item picked');
      assert.equal(status, 200);
      assert.equal(body.data.status, 'cancelled');
      assert.equal(body.data.cancellation.reason, 'Wrong item picked');
      assert.equal(body.data.cancellation.cancelledBy.name, 'Test manager');
      assert.ok(body.data.cancellation.cancelledAt);
      assert.deepEqual(await statusesOf(sale), ['in_stock', 'in_stock']);

      // The original invoice is still there, and its snapshot is untouched.
      assert.equal(await count('SalesInvoice'), 1);
      const { cancellation, status: cancelledStatus, updatedAt, ...rest } = body.data;
      const { cancellation: none, status: completedStatus, updatedAt: before, ...original } = invoice;
      assert.deepEqual(rest, original);
      assert.equal(completedStatus, 'completed');
      assert.equal(cancelledStatus, 'cancelled');

      const moves = await ctx.m.StockMovement.find({ invoice: invoice._id, type: 'IN' }).lean();
      assert.equal(moves.length, 2);
      for (const move of moves) {
        assert.equal(move.fromStatus, 'sold');
        assert.equal(move.toStatus, 'in_stock');
        assert.equal(move.change, 960);
        assert.equal(move.note, `Sale cancelled - ${invoice.invoiceNo}`);
        assert.equal(String(move.performedBy), String(ctx.users.manager._id));
      }
      assert.equal(await count('StockMovement', { invoice: invoice._id, type: 'OUT' }), 2); // the sale's own history stays
      assert.equal((await get(`/sales/${invoice._id}`, 'sales')).body.data.status, 'cancelled');
    });

    it('lets the cancelled items be sold again on a new invoice', async () => {
      const { sale, invoice } = await sold(1);
      await cancel(invoice._id, 'admin');
      const again = await sell('sales', [sale[0]._id]);
      assert.equal(again.status, 201);
      assert.match(again.body.data.invoiceNo, /-000002$/);
      assert.equal(await count('SalesInvoice'), 2);
    });

    it('allows only an Owner, Admin or Manager', async () => {
      const results = {};
      for (const who of ['sales', 'accountant', 'inventory', 'salesExtra', 'manager', 'admin', 'owner']) {
        const { sale, invoice } = await sold(1);
        results[who] = (await cancel(invoice._id, who)).status;
        if (['sales', 'accountant', 'inventory', 'salesExtra'].includes(who)) {
          assert.deepEqual(await statusesOf(sale), ['sold'], `${who} must not change stock`);
          assert.equal((await ctx.m.SalesInvoice.findById(invoice._id).lean()).status, 'completed');
        }
        await reset();
      }
      assert.deepEqual(results, { sales: 403, accountant: 403, inventory: 403, salesExtra: 403, manager: 200, admin: 200, owner: 200 });
    });

    it('needs a login', async () => {
      const { invoice } = await sold(1);
      const { status } = await call('POST', `/sales/${invoice._id}/cancel`, { body: { reason: 'No login' } });
      assert.equal(status, 401);
      assert.equal((await ctx.m.SalesInvoice.findById(invoice._id).lean()).status, 'completed');
    });

    it('requires a reason and refuses unexpected fields', async () => {
      const { sale, invoice } = await sold(1);
      const bad = async (body) => (await post(`/sales/${invoice._id}/cancel`, 'manager', body)).status;
      assert.equal(await bad({}), 400);
      assert.equal(await bad({ reason: '' }), 400);
      assert.equal(await bad({ reason: '   ' }), 400);
      assert.equal(await bad({ reason: 'ab' }), 400);
      assert.equal(await bad({ reason: 'x'.repeat(301) }), 400);
      assert.equal(await bad({ reason: { $ne: null } }), 400);
      assert.equal(await bad({ reason: 'Valid reason', status: 'completed' }), 400);
      assert.equal((await call('POST', `/sales/${invoice._id}/cancel`, { token: ctx.tokens.manager })).status, 400);
      assert.equal((await post('/sales/not-an-id/cancel', 'manager', { reason: 'Valid reason' })).status, 400);
      assert.equal((await post(`/sales/${new mongoose.Types.ObjectId()}/cancel`, 'manager', { reason: 'Valid reason' })).status, 404);
      assert.deepEqual(await statusesOf(sale), ['sold']);
      assert.equal((await ctx.m.SalesInvoice.findById(invoice._id).lean()).status, 'completed');
    });

    it('prevents cancelling the same invoice twice, even at the same moment', async () => {
      const { sale, invoice } = await sold(2);
      assert.equal((await cancel(invoice._id, 'manager')).status, 200);
      const again = await cancel(invoice._id, 'admin');
      assert.equal(again.status, 409);
      assert.match(again.body.message, /Only a completed invoice/);
      assert.equal(await count('StockMovement', { type: 'IN' }), 2); // no extra movements

      // Items sold again, then a repeated cancel of the OLD invoice must not free the new sale's items.
      const resale = (await sell('sales', sale.map((i) => i._id))).body.data;
      assert.equal((await cancel(invoice._id, 'manager')).status, 409);
      assert.deepEqual(await statusesOf(sale), ['sold', 'sold']);
      assert.equal((await ctx.m.SalesInvoice.findById(resale._id).lean()).status, 'completed');

      const second = await sold(1); // simultaneous cancellations of one invoice: exactly one wins
      const race = await Promise.all([cancel(second.invoice._id, 'manager'), cancel(second.invoice._id, 'admin'), cancel(second.invoice._id, 'owner')]);
      assert.deepEqual(race.map((r) => r.status).sort(), [200, 409, 409]);
      assert.equal(await count('StockMovement', { invoice: second.invoice._id, type: 'IN' }), 1);
    });

    it('stops, and changes nothing, when an item of the invoice is no longer marked as sold', async () => {
      const { sale, invoice } = await sold(2);
      await mark([sale[1]], 'damaged'); // for example, found damaged after the sale
      const { status, body } = await cancel(invoice._id, 'manager');
      assert.equal(status, 409);
      assert.match(body.message, /no longer marked as sold/);
      assert.deepEqual(await statusesOf(sale), ['sold', 'damaged']); // the first item was NOT restored either
      assert.equal((await ctx.m.SalesInvoice.findById(invoice._id).lean()).status, 'completed');
      assert.equal(await count('StockMovement', { type: 'IN' }), 0);
    });
  });
});