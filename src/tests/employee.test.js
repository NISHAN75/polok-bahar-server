// Employee API tests. They run ONLY against TEST_MONGODB_URI (a replica set), in a new random database that is dropped at the end.
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

const TEST_URI = process.env.TEST_MONGODB_URI?.trim();
const skip = TEST_URI ? false : 'TEST_MONGODB_URI is not set: no test database to run against';
if (TEST_URI && process.env.NODE_ENV === 'production') throw new Error('Refusing to run tests with NODE_ENV=production');

const DB_NAME = `polok_bahar_test_${Date.now()}_${randomBytes(3).toString('hex')}`;
const ctx = { tokens: {}, users: {} };

async function call(method, path, who = 'owner', body) {
  const response = await fetch(ctx.base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${ctx.tokens[who]}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
let phone = 0;
const make = (changes = {}) => ({
  name: 'করিম মিয়া', gender: 'male', dateOfBirth: '1995-04-10', mobile: `0171${String(++phone).padStart(7, '0')}`,
  presentAddress: 'Chattogram', permanentAddress: 'Feni', department: ctx.department, designation: ctx.designation,
  joiningDate: '2026-01-15', employmentType: 'full_time', emergencyContact: { name: 'Rahim', relationship: 'Brother', phone: '01812000000' }, ...changes,
});
const add = (changes, who = 'owner') => call('POST', '/employees', who, make(changes));

describe('Employees', { skip }, () => {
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
    const { Employee } = await import('../models/Employee.js');
    const { EmployeeOption } = await import('../models/EmployeeOption.js');
    const { EmployeeCounter } = await import('../models/EmployeeCounter.js');
    ctx.Employee = Employee;
    await Promise.all([User.init(), Employee.init(), EmployeeOption.init(), EmployeeCounter.init()]);
    const { createApp } = await import('../app.js');
    const { signAccess } = await import('../services/token.service.js');
    for (const role of ['owner', 'manager', 'sales']) {
      const sid = randomUUID();
      const user = await User.create({ name: role, email: `${role}@test.local`, password: 'secret-hash', role, sessions: [{ sid, expiresAt: new Date(Date.now() + 3600000) }] });
      ctx.users[role] = user.id;
      ctx.tokens[role] = signAccess(user.id, sid);
    }
    server = createApp({ nodeEnv: 'test', clientOrigins: ['http://localhost:5173'] }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    ctx.base = `http://127.0.0.1:${server.address().port}/api/v1`;
    const options = (await call('GET', '/employees/options')).body.data;
    ctx.department = options.find((o) => o.name === 'Sales')._id;
    ctx.designation = (await call('POST', '/employees/options', 'owner', { kind: 'designation', name: 'Goldsmith' })).body.data._id;
  });
  after(async () => {
    server?.close();
    if (mongoose.connection.name === DB_NAME) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('seeds six departments and rejects a repeated name', async () => {
    const { body } = await call('GET', '/employees/options');
    assert.equal(body.data.filter((o) => o.kind === 'department').length, 6);
    assert.equal((await call('POST', '/employees/options', 'owner', { kind: 'department', name: 'sales' })).status, 409);
  });

  it('gives unique, gap-free IDs to 15 concurrent requests', async () => {
    const results = await Promise.all(Array.from({ length: 15 }, () => add()));
    assert.deepEqual(results.map((r) => r.status), Array(15).fill(201));
    assert.deepEqual(results.map((r) => r.body.data.employeeId).sort(), Array.from({ length: 15 }, (_, i) => `PB-EMP-${String(i + 1).padStart(4, '0')}`));
    assert.equal(results[0].body.data.user, undefined);
  });

  it('validates input and does not let the client set the ID or status', async () => {
    for (const bad of [{ employeeId: 'X' }, { status: 'resigned' }, { name: '' }, { dateOfBirth: '2025-02-30' }, { joiningDate: '1990-01-01' }, { mobile: 'abc' }, { department: ctx.designation }]) {
      assert.equal((await add(bad)).status, 400, JSON.stringify(bad));
    }
    const id = (await add()).body.data._id;
    assert.equal((await call('PATCH', `/employees/${id}`, 'owner', { employeeId: 'PB-EMP-9999' })).status, 400);
  });

  it('asks before saving a shared mobile number', async () => {
    assert.equal((await add({ mobile: '01999-000000' })).status, 201);
    assert.equal((await add({ mobile: '+8801999000000' })).status, 409);
    assert.equal((await add({ mobile: '+8801999000000', allowSharedMobile: true })).status, 201);
  });

  it('searches, filters and paginates', async () => {
    const made = (await add({ name: 'Sabbir Unique', joiningDate: '2020-05-05', employmentType: 'contract' })).body.data;
    for (const q of [`search=${made.employeeId}`, 'search=sabbir', `search=${made.mobile}`, 'employmentType=contract', 'from=2020-01-01&to=2020-12-31']) {
      const { body } = await call('GET', `/employees?${q}`);
      assert.deepEqual(body.data.map((e) => e._id), [made._id], q);
    }
    assert.ok((await call('GET', '/employees?search=goldsm')).body.pagination.total > 1);
    const page = (await call('GET', '/employees?limit=5&page=2&sort=employeeId&order=asc')).body;
    assert.equal(page.data[0].employeeId, 'PB-EMP-0006');
    assert.equal((await call('GET', '/employees?sort=password')).status, 400);
  });

  it('updates details and status', async () => {
    const id = (await add()).body.data._id;
    assert.equal((await call('PATCH', `/employees/${id}`, 'manager', { name: 'New Name' })).body.data.name, 'New Name');
    assert.equal((await call('PATCH', `/employees/${id}/status`, 'owner', { status: 'inactive' })).body.data.status, 'inactive');
    assert.equal((await call('GET', `/employees/${id}`)).body.data.updatedBy.name, 'owner');
  });

  it('enforces permissions', async () => {
    const id = (await add({}, 'manager')).body.data._id;
    assert.equal((await call('GET', '/employees', 'sales')).status, 403);
    assert.equal((await add({}, 'sales')).status, 403);
    assert.equal((await call('GET', '/employees', null)).status, 401);
    assert.equal((await call('PATCH', `/employees/${id}/status`, 'manager', { status: 'inactive' })).status, 403);
    assert.equal((await call('PATCH', `/employees/${id}/user`, 'manager', { userId: ctx.users.sales })).status, 403);
    assert.equal((await call('GET', '/employees/users', 'manager')).status, 403);
  });

  it('links one account to one employee without exposing secrets', async () => {
    const [a, b] = [(await add()).body.data._id, (await add()).body.data._id];
    const linked = await call('PATCH', `/employees/${a}/user`, 'owner', { userId: ctx.users.sales });
    assert.equal(linked.body.data.user.email, 'sales@test.local');
    assert.doesNotMatch(JSON.stringify(linked.body), /password|sessions|secret-hash/);
    assert.equal((await call('PATCH', `/employees/${b}/user`, 'owner', { userId: ctx.users.sales })).status, 409);
    assert.equal((await call('GET', `/employees/${a}`, 'manager')).body.data.user, undefined);
    assert.ok(!(await call('GET', '/employees/users')).body.data.some((u) => u._id === ctx.users.sales));
    assert.equal((await call('PATCH', `/employees/${a}/user`, 'owner', { userId: null })).status, 200);
    assert.equal((await call('PATCH', `/employees/${b}/user`, 'owner', { userId: ctx.users.sales })).status, 200);
  });
});
