const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// --- In-memory fake Resource model with real filter semantics ---------------

const store = new Map(); // id -> plain doc
const calls = {
  create: 0,
  save: 0,
  insertMany: 0,
  findOneAndDelete: [],
  findOneAndUpdate: [],
};
// Well-formed ObjectId hex that is never seeded: exercises the true 404 path.
// (A malformed id like 'nope' would CastError -> 400 under real Mongoose.)
const ABSENT_ID = '507f1f77bcf86cd799439011';
let onBeforeDelete = null; // hook: mutate store mid-request to simulate races
let onBeforeUpdate = null;

function snapshot(doc) {
  if (!doc) return null;
  return {
    ...doc,
    toObject() {
      const { toObject, ...rest } = this;
      return { ...rest };
    },
  };
}

function matchesFilter(doc, filter) {
  for (const [key, cond] of Object.entries(filter)) {
    if (cond && typeof cond === 'object' && '$ne' in cond) {
      if (doc[key] === cond.$ne) return false;
    } else if (String(doc[key]) !== String(cond)) {
      return false;
    }
  }
  return true;
}

const Resource = require('../models/Resource');

Resource.findById = async (id) => snapshot(store.get(String(id)) || null);

Resource.find = (filter = {}) => ({
  sort: async () => [...store.values()].filter((d) => matchesFilter(d, filter)).map(snapshot),
  then: (resolve, reject) =>
    Promise.resolve(
      [...store.values()].filter((d) => matchesFilter(d, filter)).map(snapshot)
    ).then(resolve, reject),
});

Resource.findOneAndDelete = async (filter) => {
  calls.findOneAndDelete.push(filter);
  if (onBeforeDelete) onBeforeDelete();
  for (const [id, doc] of store) {
    if (matchesFilter(doc, filter)) {
      store.delete(id);
      return snapshot(doc);
    }
  }
  return null;
};

Resource.findOneAndUpdate = async (filter, update, options) => {
  calls.findOneAndUpdate.push({ filter, update, options });
  if (onBeforeUpdate) onBeforeUpdate();
  for (const doc of store.values()) {
    if (matchesFilter(doc, filter)) {
      Object.assign(doc, update.$set);
      return snapshot(doc);
    }
  }
  return null;
};

Resource.create = async () => {
  calls.create += 1;
  throw new Error('Resource.create must never be called by remove/update');
};

// A delete-and-restore could also sneak in via new Resource().save() or
// insertMany — count those too so "never restored" is fully proven.
Resource.prototype.save = async () => {
  calls.save += 1;
  throw new Error('Resource#save must never be called by remove/update');
};
Resource.insertMany = async () => {
  calls.insertMany += 1;
  throw new Error('Resource.insertMany must never be called by remove/update');
};

const controller = require('./resourceController');

// --- Helpers ----------------------------------------------------------------

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function seed(overrides = {}) {
  const doc = {
    _id: 'r1',
    name: 'API',
    owner: 'team-a',
    environment: 'dev',
    cost: 10,
    expiryDate: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
  store.set(String(doc._id), { ...doc });
  return doc;
}

beforeEach(() => {
  store.clear();
  calls.create = 0;
  calls.save = 0;
  calls.insertMany = 0;
  calls.findOneAndDelete = [];
  calls.findOneAndUpdate = [];
  onBeforeDelete = null;
  onBeforeUpdate = null;
});

// --- remove: atomic conditional delete, never delete-and-restore ------------

test('remove: unconfirmed prod delete uses $ne filter, 403, doc untouched, never restored', async () => {
  const prod = seed({ environment: 'prod' });
  const res = mockRes();

  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);

  assert.equal(calls.findOneAndDelete.length, 1);
  assert.deepEqual(calls.findOneAndDelete[0], {
    _id: 'r1',
    environment: { $ne: 'prod' },
  });
  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /X-Confirm-Delete/);
  assert.equal(calls.create, 0);
  assert.equal(calls.save, 0);
  assert.equal(calls.insertMany, 0);
  // The identical record is still there — it was never deleted.
  assert.deepEqual(store.get('r1'), prod);
});

test('remove: record flipped dev->prod mid-request is still not deleted unconfirmed', async () => {
  seed({ environment: 'dev' });
  onBeforeDelete = () => {
    store.get('r1').environment = 'prod'; // concurrent PUT lands first
  };
  const res = mockRes();

  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(store.has('r1'), true);
  assert.equal(store.get('r1').environment, 'prod');
  assert.equal(calls.create, 0);
  assert.equal(calls.save, 0);
  assert.equal(calls.insertMany, 0);
});

test('remove: unconfirmed dev delete succeeds with $ne filter', async () => {
  seed({ environment: 'dev' });
  const res = mockRes();

  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);

  assert.deepEqual(calls.findOneAndDelete[0].environment, { $ne: 'prod' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { message: 'Resource deleted' });
  assert.equal(store.has('r1'), false);
});

test('remove: confirmed prod delete uses {_id} filter only and succeeds', async () => {
  seed({ environment: 'prod' });
  const res = mockRes();

  await controller.remove(
    { params: { id: 'r1' }, headers: { 'x-confirm-delete': 'true' } },
    res
  );

  assert.deepEqual(calls.findOneAndDelete[0], { _id: 'r1' });
  assert.equal(res.statusCode, 200);
  assert.equal(store.has('r1'), false);
});

test('remove: missing (well-formed) ID -> 404 whether confirmed or not', async () => {
  let res = mockRes();
  await controller.remove({ params: { id: ABSENT_ID }, headers: {} }, res);
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Resource not found' });

  res = mockRes();
  await controller.remove(
    { params: { id: ABSENT_ID }, headers: { 'x-confirm-delete': 'true' } },
    res
  );
  assert.equal(res.statusCode, 404);
});

test('remove: malformed ID -> 400 Invalid resource ID (matches live CastError path)', async () => {
  // Under real Mongoose, 'nope' is not a valid ObjectId: findById /
  // findOneAndDelete throw CastError, which handleControllerError maps to
  // 400. The fake store cannot cast, so simulate the throw here.
  const originalFindOneAndDelete = Resource.findOneAndDelete;
  Resource.findOneAndDelete = async () => {
    const err = new Error("Cast to ObjectId failed for value 'nope'");
    err.name = 'CastError';
    throw err;
  };
  try {
    const res = mockRes();
    await controller.remove({ params: { id: 'nope' }, headers: {} }, res);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, { error: 'Invalid resource ID' });
  } finally {
    Resource.findOneAndDelete = originalFindOneAndDelete;
  }
});

// --- update: conditional write + prod-downgrade block -----------------------

test('update: downgrading a prod record is 403 and writes nothing', async () => {
  seed({ environment: 'prod', name: 'API' });
  const res = mockRes();

  await controller.update(
    { params: { id: 'r1' }, body: { environment: 'dev' }, headers: {} },
    res
  );

  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /Cannot change the environment/);
  assert.equal(calls.findOneAndUpdate.length, 0);
  assert.equal(store.get('r1').environment, 'prod');
});

test('update: normal edit uses conditional {_id, environment} filter', async () => {
  seed({ environment: 'dev', name: 'Old' });
  const res = mockRes();

  await controller.update(
    { params: { id: 'r1' }, body: { name: 'New', cost: 25 }, headers: {} },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(calls.findOneAndUpdate.length, 1);
  assert.deepEqual(calls.findOneAndUpdate[0].filter, {
    _id: 'r1',
    environment: 'dev',
  });
  assert.equal(res.body.name, 'New');
  assert.equal(res.body.cost, 25);
  assert.equal(store.get('r1').name, 'New');
});

test('update: losing the conditional race -> 409, store unchanged by this write', async () => {
  seed({ environment: 'dev', name: 'Old' });
  onBeforeUpdate = () => {
    store.get('r1').environment = 'staging'; // concurrent change lands first
  };
  const res = mockRes();

  await controller.update(
    { params: { id: 'r1' }, body: { name: 'New' }, headers: {} },
    res
  );

  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /concurrently/);
  assert.equal(store.get('r1').name, 'Old');
  assert.equal(store.get('r1').environment, 'staging');
});

test('update: missing (well-formed) record -> 404', async () => {
  const res = mockRes();
  await controller.update(
    { params: { id: ABSENT_ID }, body: { name: 'X' }, headers: {} },
    res
  );
  assert.equal(res.statusCode, 404);
});

// --- groupedCosts: Map aggregation ------------------------------------------

test('groupedCosts: __proto__ and constructor owners aggregate correctly, no pollution', async () => {
  seed({ _id: 'a', owner: '__proto__', environment: 'dev', cost: 10 });
  seed({ _id: 'b', owner: '__proto__', environment: 'dev', cost: 5 });
  seed({ _id: 'c', owner: 'constructor', environment: 'dev', cost: 7 });
  seed({ _id: 'd', owner: 'team-a', environment: 'prod', cost: 3 });
  const res = mockRes();

  await controller.groupedCosts({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  const byOwner = Object.fromEntries(res.body.map((e) => [e.owner, e.total]));
  assert.equal(byOwner['__proto__'], 15);
  assert.equal(byOwner.constructor, 7);
  assert.equal(byOwner['team-a'], 3);
  assert.equal({}.total, undefined);
  assert.equal(Object.prototype.total, undefined);
});

// --- expiry computed fields (additive; seeded relative to the real clock) ---

// UTC midday, `days` from today: avoids midnight flakiness while keeping the
// UTC start-of-day difference exact.
function expiryInDays(days) {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

test('list: responses carry expiryStatus + daysRemaining (expired/today/+3/+8/none)', async () => {
  seed({ _id: 'e-exp', expiryDate: expiryInDays(-2) });
  seed({ _id: 'e-today', expiryDate: expiryInDays(0) });
  seed({ _id: 'e-soon', expiryDate: expiryInDays(3) });
  seed({ _id: 'e-active', expiryDate: expiryInDays(8) });
  seed({ _id: 'e-none', expiryDate: null });
  const res = mockRes();

  await controller.list({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  const byId = Object.fromEntries(res.body.map((r) => [r._id, r]));
  assert.equal(byId['e-exp'].expiryStatus, 'expired');
  assert.equal(byId['e-exp'].daysRemaining, -2);
  assert.equal(byId['e-exp'].isExpired, true);
  assert.equal(byId['e-today'].expiryStatus, 'expiring-soon');
  assert.equal(byId['e-today'].daysRemaining, 0);
  assert.equal(byId['e-today'].isExpired, false);
  assert.equal(byId['e-soon'].expiryStatus, 'expiring-soon');
  assert.equal(byId['e-soon'].daysRemaining, 3);
  assert.equal(byId['e-active'].expiryStatus, 'active');
  assert.equal(byId['e-active'].daysRemaining, 8);
  assert.equal(byId['e-none'].expiryStatus, 'active');
  assert.equal(byId['e-none'].daysRemaining, null);
  assert.equal(byId['e-none'].isExpired, false);
});

test('show: response carries expiryStatus + daysRemaining', async () => {
  seed({ _id: 's1', expiryDate: expiryInDays(5) });
  const res = mockRes();

  await controller.show({ params: { id: 's1' }, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.expiryStatus, 'expiring-soon');
  assert.equal(res.body.daysRemaining, 5);
  assert.equal(res.body.isExpired, false);
});

test('expired endpoint: still returns only truly expired resources (regression)', async () => {
  seed({ _id: 'x-exp', expiryDate: expiryInDays(-1) });
  seed({ _id: 'x-today', expiryDate: expiryInDays(0) });
  seed({ _id: 'x-soon', expiryDate: expiryInDays(2) });
  seed({ _id: 'x-none', expiryDate: null });
  const res = mockRes();

  await controller.expired({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.map((r) => r._id), ['x-exp']);
  assert.equal(res.body[0].expiryStatus, 'expired');
  assert.equal(res.body[0].daysRemaining, -1);
});

test('groupedCosts regression: expiring-soon cost still counts in the active bucket', async () => {
  seed({ _id: 'g1', owner: 'team-x', cost: 40, expiryDate: expiryInDays(3) });
  seed({ _id: 'g2', owner: 'team-x', cost: 10, expiryDate: expiryInDays(-1) });
  const res = mockRes();

  await controller.groupedCosts({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  const entry = res.body.find((e) => e.owner === 'team-x');
  assert.equal(entry.active, 40);
  assert.equal(entry.expired, 10);
  assert.equal(entry.total, 50);
});
